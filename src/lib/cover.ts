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

// Atkinson-dither a 128×128 version and enlarge it with hard edges, so each
// dot is a 4×4 block that still reads at Discord's small avatar sizes.
export async function makePfp(bytes: Buffer, grid = 128) {
    const size = 512;
    const gray = await (
        await load(bytes)
    )
        .resize(grid, grid, { fit: "cover" })
        .flatten({ background: "#0d0d0d" })
        .greyscale()
        .normalise()
        .raw()
        .toBuffer();
    const tones = atkinson(
        Float32Array.from(gray, (g) => g / 255),
        grid,
        grid,
    );
    const rgb = Buffer.alloc(grid * grid * 3);
    tones.forEach((tone, i) => rgb.set(palette[tone], i * 3));
    return sharp(rgb, { raw: { width: grid, height: grid, channels: 3 } })
        .resize(size, size, { kernel: sharp.kernel.nearest })
        .png({ palette: true })
        .toBuffer();
}
