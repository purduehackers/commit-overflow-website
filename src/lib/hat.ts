import sharp from "sharp";

// Positions use the same 128×128 grid as the dithered picture.
export type Hat = { x: number; y: number; size: number };
const centered: Hat = { x: 68, y: 27, size: 64 };
const side = 64;

export async function placeHat(bytes: Buffer): Promise<Hat> {
    // Look at the undithered colors. Send only the starting coordinates to the browser.
    const pixels = await sharp(bytes, { limitInputPixels: 24_000_000 })
        .rotate()
        .resize(side, side, { fit: "cover" })
        .toColourspace("srgb")
        .ensureAlpha()
        .raw()
        .toBuffer();

    // Find a background shared by the upper corners. For busy photos or
    // tight crops, a centered sticker is more useful than a guessed edge.
    const background = (offset: number) => {
        const alpha = pixels[offset + 3];
        if (alpha < 96 || pixels[3] < 96) return alpha < 96 && pixels[3] < 96;
        return [0, 1, 2].every((c) => Math.abs(pixels[offset + c] - pixels[c]) < 32);
    };
    if (!background((side - 1) * 4)) return centered;

    // Follow the first substantial silhouette down to its wider hairline.
    // Ignore stray pixels and use the widest connected span to size the brim.
    let crown = -1;
    let left = 0,
        right = side;
    for (let y = 0; y < 48 && (crown < 0 || y <= crown + 9); y++) {
        let start = 0;
        for (let x = 0; x <= side; x++) {
            if (x < side && !background((y * side + x) * 4)) continue;
            const width = x - start;
            if (width >= 8 && start < right && x > left && (crown < 0 || width > right - left)) {
                if (crown < 0) crown = y;
                left = start;
                right = x;
            }
            start = x + 1;
        }
    }
    if (crown < 3 || right - left < 12) return centered;
    const size = Math.min(94, Math.max(42, Math.round((right - left) * 2.4)));
    // The pom-pom sits to the right of the brim. Keep the top and sides
    // inside the circular preview even when the subject is off-center.
    const inset = Math.ceil(size * 0.45) + 3;
    const x = Math.max(inset, Math.min(128 - inset, left + right + Math.round(size * 0.08)));
    const y = Math.max(2 * crown, Math.ceil(size * 0.33 + 4 + (x - 64) ** 2 / 100));
    return { x, y, size };
}
