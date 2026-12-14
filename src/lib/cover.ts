import sharp from "sharp";
const palette = [
    [13, 13, 13],
    [32, 92, 52],
    [70, 189, 102],
    [164, 255, 187],
];
const bayer = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
];
// One stockinette stitch: two slanted legs meeting in a V, with seams between
// the legs and between columns. "#" keeps the stitch's color, "." drops it one
// palette step and "+" raises it one step.
const stitch = ["#+#..#+#", "##+#.#+#", ".##+#+#.", ".###.##.", "..##.#..", "#..#.#.#", "+#....#+"];
const STITCH_W = stitch[0].length;
const STITCH_H = stitch.length;
const STITCH_SHIFT = stitch.map((row) =>
    Array.from(row, (c) => (c === "." ? -1 : c === "+" ? 1 : 0)),
);

function coverShade(g: number, x: number, y: number) {
    const v = (g / 255) * 1.135 - 0.06 + (bayer[(y >> 1) % 4][(x >> 1) % 4] / 16 - 0.47) * 0.27;
    return Math.floor(v * 4);
}

export const MAX_BYTES = 4_000_000;
export const makeCover = (bytes: Buffer) => dither(bytes, 520, 274, coverShade);

async function load(bytes: Buffer) {
    if (!bytes.length || bytes.length > MAX_BYTES) throw new Error("Invalid image size");
    const input = sharp(bytes, { limitInputPixels: 24_000_000, failOn: "error" });
    const { format } = await input.metadata();
    if (!["png", "jpeg", "webp"].includes(format ?? "")) throw new Error("Unsupported format");
    return input.rotate();
}

async function dither(bytes: Buffer, width: number, height: number, shade: typeof coverShade) {
    const gray = await (
        await load(bytes)
    )
        .resize(width, height, { fit: "cover" })
        .flatten({ background: "#0d0d0d" })
        .greyscale()
        .raw()
        .toBuffer();
    const rgb = Buffer.alloc(width * height * 3);
    for (const [i, g] of gray.entries()) {
        const index = shade(g, i % width, Math.floor(i / width));
        rgb.set(palette[Math.min(3, Math.max(0, index))], i * 3);
    }
    return sharp(rgb, { raw: { width, height, channels: 3 } })
        .png({ palette: true })
        .toBuffer();
}

// Atkinson error diffusion onto the four palette steps. Only 6/8 of each
// pixel's error is passed on, which keeps flat areas clean and contrast high.
export function atkinson(gray: Float32Array, width: number, height: number) {
    const out = new Uint8Array(width * height);
    const spread = (x: number, y: number, error: number) => {
        if (x >= 0 && x < width && y < height) gray[y * width + x] += error;
    };
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const value = gray[y * width + x];
            const index = Math.min(3, Math.max(0, Math.round(value * 3)));
            out[y * width + x] = index;
            const error = (value - index / 3) / 8;
            spread(x + 1, y, error);
            spread(x + 2, y, error);
            spread(x - 1, y + 1, error);
            spread(x, y + 1, error);
            spread(x + 1, y + 1, error);
            spread(x, y + 2, error);
        }
    }
    return out;
}

// A knitted sweater: Atkinson picks one palette color per stitch, then each
// stitch is drawn as a V so the picture reads like fair-isle colorwork.
// `scale` sets how many output pixels each pattern pixel covers. The default of
// 2 gives 16×14 px stitches, 32 across, which still read at Discord's sizes.
export async function makePfp(bytes: Buffer, scale = 2) {
    const size = 512;
    const width = STITCH_W * scale;
    const height = STITCH_H * scale;
    const cols = Math.ceil(size / width);
    const rows = Math.ceil(size / height);
    const square = await (
        await load(bytes)
    )
        .resize(size, size, { fit: "cover" })
        .flatten({ background: "#0d0d0d" })
        .greyscale()
        .normalise()
        .raw()
        .toBuffer();
    const grid = await sharp(square, { raw: { width: size, height: size, channels: 1 } })
        .resize(cols, rows, { fit: "fill" })
        .extractChannel(0)
        .raw()
        .toBuffer();
    // The seams darken each stitch, so lift the midtones to compensate.
    const tones = atkinson(
        Float32Array.from(grid, (g) => (g / 255) ** 0.8),
        cols,
        rows,
    );
    const rgb = Buffer.alloc(size * size * 3);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const row = Math.floor(y / height);
            const col = Math.floor(x / width);
            const tone = tones[row * cols + col];
            const py = Math.min(STITCH_H - 1, Math.floor((y - row * height) / scale));
            const px = Math.min(STITCH_W - 1, Math.floor((x - col * width) / scale));
            const shift = STITCH_SHIFT[py][px];
            rgb.set(palette[Math.min(3, Math.max(0, tone + shift))], (y * size + x) * 3);
        }
    }
    return sharp(rgb, { raw: { width: size, height: size, channels: 3 } })
        .png({ palette: true })
        .toBuffer();
}
