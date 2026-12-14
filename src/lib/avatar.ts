import sharp from "sharp";

export function discordAvatarUrl(id: string, hash: string | null, size: 16 | 512 = 16) {
    if (!hash) {
        const index = (BigInt(id) >> 22n) % 6n;
        return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
    }
    const extension = size === 16 && hash.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${id}/${hash}.${extension}?size=${size}`;
}

// Match the 2025 avatars. Sample one frame, keep its colors, and let CSS
// scale those sixteen pixels up to any of the display sizes on the site.
export async function pixelAvatar(input: ArrayBuffer) {
    const image = await sharp(input, { limitInputPixels: 1024 * 1024 })
        .resize(4, 4, { kernel: sharp.kernel.nearest })
        .png()
        .toBuffer();
    return new Uint8Array(image);
}
