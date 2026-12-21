import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";
import type { profileSummary } from "./agent";

// A project's link preview: who is building it, what it is, and one green
// block per update on each season day. 1200×630 is the size Discord, Slack
// and X crop large previews to, and the palette and type match the site.

const WIDTH = 1200;
const HEIGHT = 630;
const PAD = 64;
const INNER = WIDTH - PAD * 2;
const COLOR = {
    bg: "#0d0d0d",
    fg: "#f5f5f5",
    muted: "#a6a6a6",
    line: "#383838",
    faint: "#1f1f1f",
    green: "#56e878",
    pine: "#205c34",
};
// Fira Code advances every glyph 600/1000 em, so widths are exact.
const ADVANCE = 0.6;
const MAX_SEGMENTS = 7;

export type CardInput = Pick<
    ReturnType<typeof profileSummary>,
    | "season"
    | "handle"
    | "displayName"
    | "title"
    | "description"
    | "page"
    | "start"
    | "end"
    | "today"
    | "activity"
    | "stats"
    | "updates"
    | "goal"
>;

const escape = (text: string) =>
    text.replace(
        /[&<>"']/gu,
        (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
    );

// Fira Code draws no emoji, astral-plane symbols or control characters, and
// the renderer has no fallback font, so drop them rather than leave gaps.
// What remains is one UTF-16 unit per glyph, which keeps `length` exact below.
const printable = (text: string) =>
    text
        .replace(/\p{Extended_Pictographic}|\p{Cc}|\u200d|\ufe0f|[\u{10000}-\u{10ffff}]/gu, "")
        .replace(/\s+/gu, " ")
        .trim();

const columns = (size: number, width: number) => Math.floor(width / (size * ADVANCE));

function fit(line: string, size: number, width: number) {
    const max = columns(size, width);
    return line.length > max ? line.slice(0, max - 1).trimEnd() + "…" : line;
}

function wrap(paragraph: string, size: number, width: number, maxLines: number) {
    const max = columns(size, width);
    const out: string[] = [];
    let current = "";
    for (const word of paragraph.split(" ")) {
        const candidate = current ? current + " " + word : word;
        if (candidate.length <= max) {
            current = candidate;
            continue;
        }
        if (current) out.push(current);
        current = word;
        if (out.length === maxLines) break;
    }
    if (out.length < maxLines && current) out.push(current);
    const kept = out.slice(0, maxLines).map((row) => fit(row, size, width));
    const last = kept.at(-1);
    if (last !== undefined && kept.join(" ").length < paragraph.length && !last.endsWith("…")) {
        kept[kept.length - 1] = last.length < max ? last + "…" : last.slice(0, max - 1) + "…";
    }
    return kept;
}

interface TextStyle {
    x: number;
    y: number;
    size: number;
    fill: string;
    anchor?: "middle" | "end";
}

const label = (content: string, { x, y, size, fill, anchor }: TextStyle) =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${anchor ? ` text-anchor="${anchor}"` : ""}>${escape(content)}</text>`;

const month = (day: string) =>
    new Date(day + "T12:00:00Z")
        .toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
        .toUpperCase();

function graph(input: CardInput, top: number, height: number) {
    const parts: string[] = [];
    const column = INNER / input.activity.length;
    const gap = Math.min(8, column * 0.2);
    const bar = column - gap;
    const segment = (height - (MAX_SEGMENTS - 1) * 4) / MAX_SEGMENTS;
    const bottom = top + height;
    input.activity.forEach(({ day, updates }, i) => {
        const x = PAD + i * column + gap / 2;
        if (updates === 0) {
            const color = day > input.today ? COLOR.faint : COLOR.line;
            parts.push(
                `<rect x="${x}" y="${bottom - 2}" width="${bar}" height="2" fill="${color}"/>`,
            );
        }
        for (let s = 0; s < Math.min(updates, MAX_SEGMENTS); s++) {
            const y = bottom - (s + 1) * segment - s * 4;
            parts.push(
                `<rect x="${x}" y="${y}" width="${bar}" height="${segment}" fill="${COLOR.green}"/>`,
            );
        }
        if (updates > MAX_SEGMENTS) {
            parts.push(
                label(`+${updates - MAX_SEGMENTS}`, {
                    x: x + bar / 2,
                    y: top - 10,
                    size: 14,
                    fill: COLOR.green,
                    anchor: "middle",
                }),
            );
        }
        if (day === input.today) {
            parts.push(
                `<rect x="${x}" y="${bottom + 10}" width="${bar}" height="4" fill="${COLOR.pine}"/>`,
            );
        }
    });
    const labels = bottom + 40;
    parts.push(label(month(input.start), { x: PAD, y: labels, size: 16, fill: COLOR.muted }));
    parts.push(
        label(month(input.end), {
            x: WIDTH - PAD,
            y: labels,
            size: 16,
            fill: COLOR.muted,
            anchor: "end",
        }),
    );
    return parts.join("");
}

function badgeCells(x: number, y: number, done: number, goal: number) {
    const cells: string[] = [];
    for (let i = 0; i < goal; i++) {
        cells.push(
            i < done
                ? `<rect x="${x + i * 22}" y="${y}" width="16" height="16" fill="${COLOR.green}"/>`
                : `<rect x="${x + i * 22 + 1}" y="${y + 1}" width="14" height="14" fill="none" stroke="${COLOR.line}" stroke-width="2"/>`,
        );
    }
    return cells.join("");
}

function seasonDay(input: CardInput) {
    if (input.today < input.start) return `STARTS ${month(input.start)}`;
    if (input.today > input.end) return "SEASON COMPLETE";
    const index = input.activity.findIndex((a) => a.day === input.today);
    return `DAY ${index + 1} OF ${input.activity.length}`;
}

export function cardSvg(input: CardInput, avatar?: Uint8Array) {
    const title = fit(printable(input.title) || input.handle, 44, WIDTH - PAD - 224);
    const name = printable(input.displayName ?? "");
    const byline = fit(
        `@${input.handle}${name && name.toLowerCase() !== input.handle ? " · " + name : ""}`,
        22,
        WIDTH - PAD - 224,
    );
    const description = wrap(printable(input.description), 22, INNER, 2);
    const earned = input.stats.total >= input.goal;
    const avatarImage = avatar
        ? `<image x="${PAD}" y="${PAD}" width="128" height="128" href="data:image/png;base64,${Buffer.from(avatar).toString("base64")}"/>`
        : `<rect x="${PAD}" y="${PAD}" width="128" height="128" fill="${COLOR.pine}"/>`;
    const stats = [
        {
            x: PAD,
            label: earned ? "BADGE EARNED" : "BADGE",
            value: `${input.stats.total}/${input.goal} days`,
            extra: badgeCells(PAD + 186, 523, Math.min(input.stats.total, input.goal), input.goal),
        },
        {
            x: 520,
            label: "STREAK",
            value: `${input.stats.current}d · best ${input.stats.longest}d`,
        },
        { x: 860, label: "UPDATES", value: String(input.updates) },
    ];
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="Fira Code">`,
        `<rect width="${WIDTH}" height="${HEIGHT}" fill="${COLOR.bg}"/>`,
        avatarImage,
        label(`▦ COMMIT OVERFLOW ${input.season}`, { x: 224, y: 84, size: 18, fill: COLOR.green }),
        label(title, { x: 224, y: 142, size: 44, fill: COLOR.fg }),
        label(byline, { x: 224, y: 184, size: 22, fill: COLOR.muted }),
        ...description.map((line, i) =>
            label(line, { x: PAD, y: 244 + i * 32, size: 22, fill: COLOR.muted }),
        ),
        graph(input, 304, 120),
        ...stats.flatMap((s) => [
            label(s.label, {
                x: s.x,
                y: 496,
                size: 16,
                fill: earned && s.x === PAD ? COLOR.green : COLOR.muted,
            }),
            label(s.value, { x: s.x, y: 540, size: 28, fill: COLOR.fg }),
            s.extra ?? "",
        ]),
        label(input.page.replace(/^https:\/\//u, ""), {
            x: PAD,
            y: 598,
            size: 16,
            fill: COLOR.muted,
        }),
        label(seasonDay(input), {
            x: WIDTH - PAD,
            y: 598,
            size: 16,
            fill: COLOR.muted,
            anchor: "end",
        }),
        `</svg>`,
    ].join("");
}

// The site's sixteen-pixel avatar, scaled up with hard edges the way pages show it.
export async function cardAvatar(pixels: Uint8Array) {
    const image = sharp(pixels).resize(128, 128, { kernel: sharp.kernel.nearest }).png();
    return new Uint8Array(await image.toBuffer());
}

export function renderCard(input: CardInput, fontFile: string, avatar?: Uint8Array) {
    const rendered = new Resvg(cardSvg(input, avatar), {
        font: { fontFiles: [fontFile], loadSystemFonts: false, defaultFontFamily: "Fira Code" },
    });
    return new Uint8Array(rendered.render().asPng());
}

export function cardAlt(input: CardInput) {
    return `${input.title} by @${input.handle}: ${input.stats.total} of ${input.goal} badge days and ${input.updates} updates in Commit Overflow ${input.season}.`;
}
