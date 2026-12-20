// Pixel wind that curls through the trees.
//
// A gust is a few "ribbons". Each ribbon's head follows a path built from classic
// animation ideas: it eases out (fast start, slow finish), weaves along a gentle arc,
// and now and then loops into a curl (a prolate cycloid: a circle spinning faster than
// it travels draws a loop). Its trail fades behind it, and frost specks spin off the
// head, keep drifting after it, and settle (follow-through). Everything is drawn on
// two low-resolution canvases scaled up with hard edges, one behind the front trees
// and one in front, so a ribbon can pass behind a tree and come out in front of it.
//
// When a ribbon's head touches a tree, the tree's tiers step over one pixel at a time
// in the direction the wind is moving there, the tip lagging behind the lower tiers
// (drag) and overshooting once before it settles. Trunks never move.

import type { WindSettings as Values } from "./settings";

export type Tree = {
    el: SVGGraphicsElement;
    tiers: SVGGraphicsElement[]; // bottom (t0) to tip
    layer: "hdr" | "fg" | "mid" | "bg";
    u: number; // art pixel size in the tree's own units
    flip: number; // -1 for mirrored copies
    rect?: DOMRect;
    busyUntil?: number; // a tree mid-sway isn't restarted by wind going the same way
    busyDir?: number;
};

// Chimney smoke in a gust: the plume tears apart. Each puff (a `.puff-wind` wrapper around
// a CSS-animated `.puff`) is carried downwind on its own path, tumbling and thinning out,
// while the chimney keeps sending up fresh smoke. A blown-away puff comes back once its
// CSS cycle restarts at the chimney.
export type Smoke = { el: SVGGraphicsElement; rect?: DOMRect };
type Gone = { anim: Animation; puff: Element; progress: number };

type Point = { x: number; y: number; front: boolean; born: number };
type Curl = { at: number; dur: number; r: number; up: number };
type Ribbon = {
    ox: number;
    oy: number;
    dir: number;
    start: number;
    life: number;
    v0: number;
    weave: number;
    freq: number;
    phase: number;
    depthFreq: number;
    depthPhase: number;
    curls: Curl[];
    sampled: number;
    points: Point[];
    hit: Set<object>;
    frostDue: number;
    head?: { x: number; y: number; vx: number; vy: number; front: boolean };
};
type Speck = {
    x: number;
    y: number;
    vx: number;
    vy: number;
    born: number;
    life: number;
    front: boolean;
    seed: number;
};

const WIND = [227, 248, 235];
const FROST = [245, 255, 248];

export function createWind(opts: {
    back: HTMLCanvasElement;
    front: HTMLCanvasElement;
    trees: () => Tree[];
    smoke?: () => Smoke[];
    values: () => Values;
    pixelSize: () => number; // CSS px per wind pixel
}) {
    const bctx = opts.back.getContext("2d")!;
    const fctx = opts.front.getContext("2d")!;
    let ribbons: Ribbon[] = [];
    let specks: Speck[] = [];
    let P = 2;
    let raf = 0;
    let last = performance.now() / 1000;
    // The wind is drawn "on threes" like hand-drawn animation: it only changes
    // `windFps` times a second (8 = every third frame at 24 fps), holding in between.
    let lastFrame = -1;
    const fps = () => opts.values().windFps || 60;
    const heldClock = () => Math.floor((performance.now() / 1000) * fps()) / fps();

    function resize() {
        P = Math.max(1, opts.pixelSize());
        for (const c of [opts.back, opts.front]) {
            c.width = Math.ceil(innerWidth / P);
            c.height = Math.ceil(innerHeight / P);
            c.style.width = `${c.width * P}px`;
            c.style.height = `${c.height * P}px`;
        }
        for (const t of opts.trees()) t.rect = t.el.getBoundingClientRect();
        for (const s of opts.smoke?.() ?? []) s.rect = s.el.getBoundingClientRect();
    }

    // Distance travelled with ease-out: full speed at the start, zero at the end of life.
    const travel = (r: Ribbon, t: number) => {
        const k = Math.min(t, r.life) / r.life;
        return r.v0 * r.life * (1 - (1 - k) ** 2) * 0.5;
    };
    const speedAt = (r: Ribbon, t: number) => r.v0 * Math.max(0, 1 - t / r.life);

    function position(r: Ribbon, t: number) {
        const fade = 1 - 0.6 * Math.min(1, t / r.life);
        let x = travel(r, t);
        let y = r.weave * fade * Math.sin(2 * Math.PI * r.freq * t + r.phase);
        let depth = Math.sin(2 * Math.PI * r.depthFreq * t + r.depthPhase);
        for (const c of r.curls) {
            const u = (t - c.at) / c.dur;
            if (u <= 0 || u >= 1) continue;
            const e = Math.sin(Math.PI * u) ** 0.6; // ease the loop in and out
            const a = 2 * Math.PI * u;
            x += c.r * e * Math.sin(a); // along the direction of travel
            y -= c.up * c.r * e * (1 - Math.cos(a)); // curls loop over the top or dip under
            depth = Math.cos(a); // the far side of a loop goes behind
        }
        return { x: r.ox + r.dir * x, y: r.oy + y, front: depth >= 0 };
    }

    // `reach` is how far the gust carries, as a fraction of the screen width.
    function gust(clientX: number, clientY: number, dir: number, reach: number) {
        const v = opts.values();
        // Back-date by one drawing so the very next screen frame already shows wind.
        const now = heldClock() - 1 / fps();
        lastFrame = -1;
        const n = v.ribbons;
        for (let i = 0; i < n; i++) {
            const life = v.life * (0.85 + Math.random() * 0.3);
            // With ease-out the distance covered is v0 * life / 2.
            const v0 = ((2 * reach * innerWidth) / P / life) * (0.9 + Math.random() * 0.2);
            const r: Ribbon = {
                ox: clientX / P + (Math.random() - 0.5) * 3,
                oy: clientY / P + (i - (n - 1) / 2) * v.spread + (Math.random() - 0.5) * 2,
                dir,
                start: now + i * 0.09 + Math.random() * 0.05, // overlapping action
                life,
                v0,
                weave: v.weave * (0.7 + Math.random() * 0.6),
                freq: v.weaveFreq * (0.8 + Math.random() * 0.4),
                phase: Math.random() * Math.PI * 2,
                depthFreq: 0.4 + Math.random() * 0.4,
                depthPhase: Math.random() * Math.PI * 2,
                curls: [],
                sampled: 0,
                points: [],
                hit: new Set(),
                frostDue: 0,
            };
            for (let k = 0; k < v.curls; k++) {
                const at = life * (0.12 + (0.6 * (k + Math.random() * 0.8)) / Math.max(1, v.curls));
                const rad = v.curlSize * (0.7 + Math.random() * 0.6);
                const sp = Math.max(8, speedAt(r, at));
                // A loop only forms when the spin outruns the forward motion.
                const dur = Math.min(1.2, (0.75 * 2 * Math.PI * rad) / sp);
                r.curls.push({ at, dur, r: rad, up: Math.random() < 0.6 ? 1 : -1 });
            }
            ribbons.push(r);
        }
    }

    // `slow` stretches the timing: far-off trees appear to move more slowly.
    function sway(tree: Tree, dir: number, slow = 1) {
        const v = opts.values();
        const stepMs = v.stepMs * slow;
        const nowMs = performance.now();
        if (tree.busyUntil && nowMs < tree.busyUntil && tree.busyDir === dir) return;
        const amount = v[`${tree.layer}Amount`];
        if (!amount) return;
        const steps: number[] = [];
        for (let i = 1; i <= amount; i++) steps.push(i);
        const hold = Math.max(1, Math.round(v.holdMs / v.stepMs));
        for (let i = 0; i < hold; i++) steps.push(amount);
        for (let i = amount - 1; i >= 0; i--) steps.push(i);
        tree.tiers.forEach((tier, t) => {
            if (t < v.still) return;
            const seq = [...steps];
            // The tip and the tier below it overshoot once, then settle.
            if (v.follow && t >= tree.tiers.length - 2) seq.push(-1, -1, 0);
            const frames = [{ translate: "0px 0px", offset: 0, easing: "steps(1, end)" }];
            seq.forEach((s, i) =>
                frames.push({
                    translate: `${s * dir * tree.flip * tree.u}px 0px`,
                    offset: (i + 1) / (seq.length + 1),
                    easing: "steps(1, end)",
                }),
            );
            frames.push({ translate: "0px 0px", offset: 1, easing: "steps(1, end)" });
            for (const a of tier.getAnimations()) a.cancel();
            tier.animate(frames, {
                duration: (seq.length + 1) * stepMs,
                delay: t * v.tierLagMs * slow,
            });
        });
        tree.busyDir = dir;
        tree.busyUntil =
            nowMs + ((steps.length + 4) * v.stepMs + tree.tiers.length * v.tierLagMs) * slow;
    }

    // A visible gust only pushes the trees nearest the viewer: the front landscape
    // trees and the header trees (and the middle row, if `gustMid` is on).
    const near = (tree: Tree, v: Values) =>
        tree.layer === "fg" || tree.layer === "hdr" || (tree.layer === "mid" && v.gustMid > 0);

    // A distant breeze: no visible wind, just a ripple through one stretch of the far
    // forest. It travels slower than a near gust and stirs only some of the trees it crosses.
    type Breeze = {
        start: number;
        from: number;
        to: number;
        dir: number;
        front: number;
        hit: Set<Tree>;
    };
    const breezes: Breeze[] = [];
    function breeze() {
        const v = opts.values();
        const span = v.breezeWidth * innerWidth;
        const left = Math.random() * Math.max(0, innerWidth - span);
        const dir = Math.random() < 0.5 ? 1 : -1;
        const from = dir > 0 ? left : left + span;
        breezes.push({
            start: performance.now() / 1000,
            from,
            to: from + dir * span,
            dir,
            front: from,
            hit: new Set(),
        });
    }
    function moveBreezes(now: number, v: Values) {
        for (let i = breezes.length - 1; i >= 0; i--) {
            const b = breezes[i];
            const travelled = Math.min(Math.abs(b.to - b.from), (now - b.start) * v.breezeSpeed);
            const front = b.from + b.dir * travelled;
            const lo = Math.min(b.front, front),
                hi = Math.max(b.front, front);
            for (const tree of opts.trees()) {
                if (near(tree, v) || tree.layer === "hdr" || !tree.rect || b.hit.has(tree))
                    continue;
                const cx = (tree.rect.left + tree.rect.right) / 2;
                if (cx < lo || cx > hi) continue;
                b.hit.add(tree);
                if (Math.random() < v.breezeChance) sway(tree, b.dir, v.breezeSlow);
            }
            b.front = front;
            if (front === b.to) breezes.splice(i, 1);
        }
    }

    // Push any tree this point of the wind touches, in the direction the air moves there.
    function touch(r: Ribbon, cx: number, cy: number, dir: number, trees: Tree[], reach: number) {
        const v = opts.values();
        for (const tree of trees) {
            const rc = tree.rect;
            if (!rc || r.hit.has(tree) || !near(tree, v)) continue;
            if (
                cx > rc.left - reach &&
                cx < rc.right + reach &&
                cy > rc.top - reach &&
                cy < rc.bottom + reach
            ) {
                r.hit.add(tree);
                sway(tree, dir);
            }
        }
        for (const s of opts.smoke?.() ?? []) {
            const rc = s.rect;
            if (!rc || r.hit.has(s)) continue;
            if (
                cx > rc.left - reach &&
                cx < rc.right + reach &&
                cy > rc.top - reach &&
                cy < rc.bottom + reach
            ) {
                r.hit.add(s);
                scatter(s, dir);
            }
        }
    }

    const gone = new Map<Element, Gone>();
    const progressOf = (puff: Element) =>
        (puff.getAnimations()[0]?.effect?.getComputedTiming().progress as
            | number
            | null
            | undefined) ?? null;

    // Keyframes for one bit of smoke carried off by the wind, in whole scene pixels.
    function blown(dir: number, dist: number, lift: number, tumble: number): Keyframe[] {
        const tumbles = 1 + Math.random() * 1.5;
        const phase = Math.random() * Math.PI * 2;
        const frames: Keyframe[] = [];
        for (let i = 0, n = 16; i <= n; i++) {
            const k = i / n;
            const ease = 1 - (1 - k) ** 3; // whipped off fast, then drifting
            const x = Math.round(dir * dist * ease);
            const y = Math.round(
                -lift * ease + tumble * Math.sin(phase + k * tumbles * 2 * Math.PI) * k,
            );
            const opacity = Math.round(Math.max(0, 1 - k * 1.15) * 4) / 4;
            frames.push({
                transform: `translate(${x}px, ${y}px)`,
                opacity,
                easing: "steps(1, end)",
            });
        }
        return frames;
    }

    function scatter(s: Smoke, dir: number) {
        const v = opts.values();
        const toScene = s.el.getScreenCTM()?.inverse();
        for (const wrap of s.el.querySelectorAll(".puff-wind")) {
            const puff = wrap.firstElementChild;
            if (!puff || gone.has(wrap)) continue;
            const progress = progressOf(puff);
            if (progress === null) continue;
            // Puffs higher up the plume are more exposed and get carried further.
            const exposure = 0.6 + 0.4 * progress;
            const ms = v.smokeScatterMs * (0.8 + Math.random() * 0.4);
            const delay = Math.random() * 120;
            const dist = v.smokeScatter * exposure * (0.5 + Math.random());
            const lift = (Math.random() - 0.4) * v.smokeSpread * 2.5; // mostly up, sometimes down
            const anim = wrap.animate(blown(dir, dist, lift, v.smokeSpread * 0.5), {
                duration: ms,
                delay,
                fill: "forwards",
            });
            gone.set(wrap, { anim, puff, progress });

            // Wisps tear off the puff and fly further, fading sooner.
            const box = puff.getBoundingClientRect();
            const style = getComputedStyle(puff);
            if (!toScene || !box.width || +style.opacity === 0) continue;
            for (let i = 0; i < v.smokeBits; i++) {
                const at = new DOMPoint(
                    box.left + Math.random() * box.width,
                    box.top + Math.random() * box.height,
                ).matrixTransform(toScene);
                const bit = document.createElementNS("http://www.w3.org/2000/svg", "rect");
                const size = Math.random() < 0.7 ? 1 : 2;
                bit.setAttribute("x", String(Math.round(at.x)));
                bit.setAttribute("y", String(Math.round(at.y)));
                bit.setAttribute("width", String(size));
                bit.setAttribute("height", String(size));
                bit.setAttribute("fill", style.fill);
                bit.setAttribute("opacity", style.opacity);
                s.el.append(bit);
                const spread = (Math.random() - 0.5) * v.smokeSpread * 4;
                bit.animate(
                    blown(dir, dist * (1.1 + Math.random() * 0.7), lift + spread, v.smokeSpread),
                    {
                        duration: ms * (0.55 + Math.random() * 0.3),
                        delay: delay + Math.random() * 80,
                        fill: "forwards",
                    },
                ).onfinish = () => bit.remove();
            }
        }
    }

    // Once a blown-away puff's cycle starts over at the chimney, show it again.
    function reviveSmoke() {
        for (const [wrap, g] of gone) {
            const p = progressOf(g.puff);
            if (p === null || p < g.progress - 0.001) {
                g.anim.cancel();
                gone.delete(wrap);
            } else g.progress = p;
        }
    }

    let measured = 0;
    function tick() {
        raf = requestAnimationFrame(tick);
        const frame = Math.floor((performance.now() / 1000) * fps());
        if (frame === lastFrame) return;
        lastFrame = frame;
        const now = frame / fps();
        // Layout can shift without a resize (fonts loading, the countdown appearing).
        if (now - measured > 1) {
            measured = now;
            for (const t of opts.trees()) t.rect = t.el.getBoundingClientRect();
            for (const s of opts.smoke?.() ?? []) s.rect = s.el.getBoundingClientRect();
        }
        reviveSmoke();
        moveBreezes(now, opts.values());
        const dt = Math.min(0.25, now - last);
        last = now;
        const v = opts.values();
        const trees = opts.trees();
        const reach = v.hitRadius * P;

        for (const r of ribbons) {
            const t = now - r.start;
            if (t < 0) continue;
            // Sample the path finely so the trail has no gaps.
            const end = Math.min(t, r.life);
            let prev = r.points[r.points.length - 1];
            for (let s = r.sampled; s <= end; s += 1 / 480) {
                const p = position(r, s);
                const x = Math.round(p.x),
                    y = Math.round(p.y);
                if (!prev || prev.x !== x || prev.y !== y) {
                    // Check every pixel of the path against the trees, not just where the head
                    // ends up this frame, so a dropped frame never lets the wind skip a tree.
                    const dir = prev && x !== prev.x ? Math.sign(x - prev.x) : r.dir;
                    touch(r, x * P, y * P, dir, trees, reach);
                    prev = { x, y, front: v.depth ? p.front : true, born: r.start + s };
                    r.points.push(prev);
                }
                r.sampled = s;
            }
            if (t <= r.life) {
                const a = position(r, end),
                    b = position(r, Math.max(0, end - 0.03));
                r.head = {
                    x: a.x,
                    y: a.y,
                    vx: (a.x - b.x) / 0.03,
                    vy: (a.y - b.y) / 0.03,
                    front: a.front,
                };
                // Frost spins off the head (secondary action).
                r.frostDue += (v.frost / r.life) * dt;
                while (r.frostDue >= 1) {
                    r.frostDue -= 1;
                    const ang = Math.random() * Math.PI * 2;
                    specks.push({
                        x: a.x,
                        y: a.y,
                        vx: r.head.vx * 0.55 + Math.cos(ang) * 12,
                        vy: r.head.vy * 0.4 + Math.sin(ang) * 10,
                        born: now,
                        life: 1.2 + Math.random() * 1.4,
                        front: Math.random() < 0.6,
                        seed: Math.random() * 10,
                    });
                }
            } else r.head = undefined;
            const cutoff = now - v.trail;
            while (r.points.length && r.points[0].born < cutoff) r.points.shift();
        }
        ribbons = ribbons.filter((r) => now - r.start < r.life + v.trail + 0.1);

        for (const s of specks) {
            const drag = Math.pow(0.35, dt); // slows down, then drifts and settles
            s.vx *= drag;
            s.vy = s.vy * drag + 9 * dt;
            // a slow swirl so specks keep curling after the gust has passed
            const sw = Math.sin((now - s.born) * 3 + s.seed) * 6 * dt;
            s.x += s.vx * dt + sw;
            s.y += s.vy * dt;
        }
        specks = specks.filter((s) => now - s.born < s.life);

        bctx.clearRect(0, 0, opts.back.width, opts.back.height);
        fctx.clearRect(0, 0, opts.front.width, opts.front.height);
        const fill = (
            ctx: CanvasRenderingContext2D,
            c: number[],
            a: number,
            x: number,
            y: number,
            w = 1,
        ) => {
            ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${a})`;
            ctx.fillRect(x, y, w, w);
        };
        for (const r of ribbons) {
            for (const p of r.points) {
                const age = (now - p.born) / v.trail;
                if (age < 0) continue;
                // Quantized fade keeps the trail looking like pixel art.
                const a = Math.ceil((1 - age) * 4) / 4;
                if (a <= 0) continue;
                const ctx = p.front ? fctx : bctx;
                fill(ctx, WIND, +(a * v.windOpacity).toFixed(2), p.x, p.y);
                if (v.thick > 1 && age < 0.5)
                    fill(ctx, WIND, +(a * v.windOpacity * 0.6).toFixed(2), p.x, p.y + 1);
                if (v.thick > 2 && age < 0.25)
                    fill(ctx, WIND, +(a * v.windOpacity * 0.4).toFixed(2), p.x, p.y - 1);
            }
            if (r.head)
                fill(
                    r.head.front ? fctx : bctx,
                    FROST,
                    Math.min(1, v.windOpacity * 1.6),
                    Math.round(r.head.x),
                    Math.round(r.head.y),
                );
        }
        for (const s of specks) {
            const age = (now - s.born) / s.life;
            if (Math.floor(now * 9 + s.seed) % 5 === 0) continue; // twinkle
            fill(
                s.front ? fctx : bctx,
                FROST,
                age > 0.7 ? 0.45 : 0.9,
                Math.round(s.x),
                Math.round(s.y),
            );
        }
    }

    const onResize = () => resize();
    addEventListener("resize", onResize);
    addEventListener("scroll", onResize, { passive: true });
    resize();
    tick();

    return {
        gust,
        breeze,
        resize,
        destroy() {
            cancelAnimationFrame(raf);
            removeEventListener("resize", onResize);
            removeEventListener("scroll", onResize);
        },
    };
}
