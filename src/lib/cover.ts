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
export const MAX_BYTES = 4_000_000;
export const makeCover = (bytes: Buffer) => dither(bytes, 520, 274);
export const makePfp = (bytes: Buffer) => dither(bytes, 512, 512);

async function dither(bytes: Buffer, width: number, height: number) {
    if (!bytes.length || bytes.length > MAX_BYTES) throw new Error("Invalid image size");
    const input = sharp(bytes, { limitInputPixels: 24_000_000, failOn: "error" });
    const { format } = await input.metadata();
    if (!["png", "jpeg", "webp"].includes(format ?? "")) throw new Error("Unsupported format");
    const gray = await input
        .rotate()
        .resize(width, height, { fit: "cover" })
        .flatten({ background: "#0d0d0d" })
        .greyscale()
        .raw()
        .toBuffer();
    const rgb = Buffer.alloc(width * height * 3);
    for (const [i, g] of gray.entries()) {
        const x = i % width,
            y = Math.floor(i / width);
        const v = (g / 255) * 1.135 - 0.06 + (bayer[(y >> 1) % 4][(x >> 1) % 4] / 16 - 0.47) * 0.27;
        rgb.set(palette[Math.min(3, Math.max(0, Math.floor(v * 4)))], i * 3);
    }
    return sharp(rgb, { raw: { width, height, channels: 3 } })
        .png({ palette: true })
        .toBuffer();
}
