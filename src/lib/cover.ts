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
// Each rank occurs four times. The low and high ranks trace opposing
// diagonals; the intervening ranks fill the gaps in checkerboard order.
const crosshatch = [
    [0, 12, 5, 11, 3, 15, 4, 10],
    [9, 1, 8, 6, 13, 7, 14, 2],
    [4, 10, 2, 14, 5, 11, 1, 13],
    [12, 7, 15, 3, 9, 0, 8, 6],
    [3, 15, 4, 10, 0, 12, 5, 11],
    [13, 6, 14, 2, 8, 1, 9, 7],
    [5, 11, 1, 13, 4, 10, 2, 14],
    [8, 0, 9, 7, 12, 6, 15, 3],
];

function coverShade(g: number, x: number, y: number) {
    const v = (g / 255) * 1.135 - 0.06 + (bayer[(y >> 1) % 4][(x >> 1) % 4] / 16 - 0.47) * 0.27;
    return Math.floor(v * 4);
}

function avatarShade(g: number, x: number, y: number) {
    // Six output pixels per stitch leave three in the 256px preview.
    const rank = crosshatch[Math.floor(y / 6) % 8][Math.floor(x / 6) % 8];
    // Keep the darkest outlines and brightest highlights solid. Give low
    // midtones more of the palette so a dark portrait stays legible at 40px.
    let shade;
    if (g < 56) shade = (g - 20) / 144;
    else if (g < 92) shade = 0.25 + (g - 56) / 24;
    else shade = 1.75 + (g - 92) / 110;
    return Math.round(shade + ((rank + 0.5) / 16 - 0.5) * 1.1);
}

export const MAX_BYTES = 4_000_000;
export const makeCover = (bytes: Buffer) => dither(bytes, 520, 274, coverShade);
export const makePfp = (bytes: Buffer) => dither(bytes, 512, 512, avatarShade);

async function dither(bytes: Buffer, width: number, height: number, shade: typeof coverShade) {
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
        const index = shade(g, i % width, Math.floor(i / width));
        rgb.set(palette[Math.min(3, Math.max(0, index))], i * 3);
    }
    return sharp(rgb, { raw: { width, height, channels: 3 } })
        .png({ palette: true })
        .toBuffer();
}
