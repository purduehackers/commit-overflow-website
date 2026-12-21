import sharp from "sharp";
const palette = [
    [13, 13, 13],
    [32, 92, 52],
    [70, 189, 102],
    [164, 255, 187],
];

export const MAX_BYTES = 4_000_000;
const COVER_WIDTH = 520;
const COVER_HEIGHT = 274;

async function load(bytes: Buffer, maxBytes = MAX_BYTES) {
    if (!bytes.length || bytes.length > maxBytes) throw new Error("Invalid image size");
    const input = sharp(bytes, { limitInputPixels: 24_000_000, failOn: "error" });
    const { format } = await input.metadata();
    if (!["png", "jpeg", "webp", "gif"].includes(format ?? ""))
        throw new Error("Unsupported format");
    return input.rotate();
}

async function grayGrid(bytes: Buffer, width: number, height: number, maxBytes = MAX_BYTES) {
    const gray = await (
        await load(bytes, maxBytes)
    )
        .resize(width, height, { fit: "cover" })
        .flatten({ background: "#0d0d0d" })
        .greyscale()
        .normalise()
        .raw()
        .toBuffer();
    return Float32Array.from(gray, (g) => g / 255);
}

function paint(tones: Uint8Array, width: number, height: number) {
    const rgb = Buffer.alloc(width * height * 3);
    tones.forEach((tone, i) => rgb.set(palette[tone], i * 3));
    return sharp(rgb, { raw: { width, height, channels: 3 } });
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

// Same Atkinson palette as the PFP generator. Covers stay at 520×274 so
// project photos remain readable on cards and the project page.
export async function makeCover(bytes: Buffer, maxBytes = MAX_BYTES) {
    const tones = atkinson(
        await grayGrid(bytes, COVER_WIDTH, COVER_HEIGHT, maxBytes),
        COVER_WIDTH,
        COVER_HEIGHT,
    );
    return paint(tones, COVER_WIDTH, COVER_HEIGHT).png({ palette: true }).toBuffer();
}

// Atkinson-dither a 128×128 version and enlarge it with hard edges, so each
// dot is a 4×4 block that still reads at Discord's small avatar sizes.
export async function makePfp(bytes: Buffer, grid = 128) {
    const size = 512;
    const tones = atkinson(await grayGrid(bytes, grid, grid), grid, grid);
    return paint(tones, grid, grid)
        .resize(size, size, { kernel: sharp.kernel.nearest })
        .png({ palette: true })
        .toBuffer();
}
