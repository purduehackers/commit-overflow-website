import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import sharp from "sharp";
import { cardAlt, cardAvatar, cardSvg, renderCard, type CardInput } from "../src/lib/og";

const font = fileURLToPath(new URL("../src/assets/fonts/FiraCode-Regular.ttf", import.meta.url));
const days = Array.from({ length: 22 }, (_, i) =>
    new Date(Date.UTC(2026, 11, 21 + i)).toISOString().slice(0, 10),
);
const card: CardInput = {
    season: "2026",
    handle: "builder",
    displayName: "Builder 🎄",
    title: "A <very> long project title that will not fit on one line of the card",
    description: "Writing a compiler & a terminal emulator. ".repeat(6),
    page: "https://commit.purduehackers.com/@builder",
    start: days[0]!,
    end: days.at(-1)!,
    today: days[3]!,
    activity: days.map((day, i) => ({ day, updates: [2, 0, 9, 1][i] ?? 0 })),
    stats: { total: 3, longest: 2, current: 1 },
    updates: 12,
    goal: 10,
};

await test("project previews escape member text and drop glyphs the font can't draw", () => {
    const svg = cardSvg(card);
    assert.match(svg, /A &lt;very&gt; long project title/);
    assert.doesNotMatch(svg, /<very>/);
    assert.doesNotMatch(svg, /🎄/);
    assert.match(svg, /\+2</);
    assert.match(svg, /DAY 4 OF 22/);
    assert.match(svg, /…/);
    assert.match(cardAlt(card), /3 of 10 badge days/);
});

await test("project previews render as 1200×630 PNGs with the pixel avatar", async () => {
    const pixels = await sharp({
        create: { width: 4, height: 4, channels: 3, background: "#56e878" },
    })
        .png()
        .toBuffer();
    const avatar = await cardAvatar(new Uint8Array(pixels));
    assert.deepEqual(
        await sharp(avatar)
            .metadata()
            .then((m) => [m.width, m.height]),
        [128, 128],
    );
    const png = renderCard(card, font, avatar);
    const meta = await sharp(png).metadata();
    assert.equal(meta.format, "png");
    assert.equal(meta.width, 1200);
    assert.equal(meta.height, 630);
    if (process.env.OG_PREVIEW) await sharp(png).toFile(process.env.OG_PREVIEW);
});
