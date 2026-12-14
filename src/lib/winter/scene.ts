// Turns the winter artwork into inline SVG so wind.ts can move individual tree tiers.
// The page starts with plain images (header firs as <img>, the landscape as a CSS
// background); this swaps them for the same drawings without changing how they look.

import type { Smoke, Tree } from "./wind";

const SVG = "http://www.w3.org/2000/svg";
const parse = (text: string) =>
    new DOMParser().parseFromString(text, "image/svg+xml").documentElement;

// Replace the header's <img class="west|east"> with the same SVG, inline.
export function inlineHeaderTrees(svgs: { west: string; east: string }) {
    for (const side of ["west", "east"] as const) {
        const img = document.querySelector<HTMLImageElement>(`h1 img.${side}`);
        if (!img) continue;
        const svg = document.importNode(parse(svgs[side]), true) as unknown as SVGSVGElement;
        svg.setAttribute("class", side);
        svg.setAttribute("aria-hidden", "true");
        svg.style.cssText = "width:100%;height:auto;display:block;overflow:visible";
        img.replaceWith(svg);
    }
}

// Draw clearing.svg inside `.landscape` as two layers: everything before its #wind
// marker goes in `.land-back` (behind the wind), the rest in `.land-front`. The scene
// is repeated side by side and centred, like the `center bottom / repeat-x` background.
export function createLandscape(landscape: HTMLElement) {
    const back = document.createElementNS(SVG, "svg");
    const front = document.createElementNS(SVG, "svg");
    back.setAttribute("class", "land-back");
    front.setAttribute("class", "land-front");
    for (const el of [back, front]) {
        el.setAttribute("preserveAspectRatio", "none");
        el.setAttribute("shape-rendering", "crispEdges");
        el.setAttribute("aria-hidden", "true");
    }
    landscape.append(back, front);
    landscape.style.backgroundImage = "none";

    return function build(text: string) {
        const nodes = [...parse(text).children];
        const split = nodes.findIndex((n) => n.id === "wind");
        const shared = nodes.filter((n) => n.tagName === "defs" || n.tagName === "style");
        const behind = nodes.slice(0, split).filter((n) => !shared.includes(n));
        const ahead = nodes.slice(split + 1).filter((n) => !shared.includes(n));
        const height = landscape.clientHeight || 1;
        const width = (landscape.clientWidth / height) * 76;
        const x0 = 320 - width / 2;
        back.replaceChildren(...shared.map((d) => document.importNode(d, true)));
        front.replaceChildren();
        for (const el of [back, front]) el.setAttribute("viewBox", `${x0} 0 ${width} 76`);
        for (let k = Math.floor(x0 / 640); k <= Math.floor((x0 + width) / 640); k++) {
            for (const [target, list] of [
                [back, behind],
                [front, ahead],
            ] as const) {
                const g = document.createElementNS(SVG, "g");
                g.setAttribute("transform", `translate(${640 * k} 0)`);
                for (const n of list) {
                    const copy = document.importNode(n, true) as Element;
                    for (const e of [copy, ...copy.querySelectorAll("#smoke")])
                        if (e.id === "smoke") e.classList.add("smoke");
                    copy.removeAttribute("id");
                    copy.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
                    g.append(copy);
                }
                target.append(g);
            }
        }
    };
}

// Every copy of the chimney smoke.
export function collectSmoke(): Smoke[] {
    return [
        ...document.querySelectorAll<SVGGraphicsElement>(".land-back .smoke, .land-front .smoke"),
    ].map((el) => ({ el }));
}

// Every inline tree, with its tiers ordered from the lowest branches to the tip.
export function collectTrees(): Tree[] {
    const els = document.querySelectorAll<SVGGraphicsElement>(
        ".land-back .tree, .land-front .tree, h1 svg .tree",
    );
    return [...els].map((el) => {
        const cl = el.classList;
        const layer = cl.contains("fg")
            ? "fg"
            : cl.contains("mid")
              ? "mid"
              : cl.contains("bg")
                ? "bg"
                : "hdr";
        const tiers = [...el.querySelectorAll<SVGGraphicsElement>(":scope > .tier")].sort(
            (a, b) => +a.style.getPropertyValue("--t") - +b.style.getPropertyValue("--t"),
        );
        const ctm = el.getScreenCTM();
        return {
            el,
            tiers,
            layer,
            u: parseFloat(el.style.getPropertyValue("--u")) || 1,
            flip: ctm && ctm.a < 0 ? -1 : 1,
        };
    });
}
