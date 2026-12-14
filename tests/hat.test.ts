import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { placeHat } from "../src/lib/hat";

async function silhouette(left: number, top: number, width: number, transparent = false) {
    const pixels = Buffer.alloc(64 * 64 * 4, transparent ? 0 : 255);
    for (let y = top; y < 64; y++) {
        for (let x = left; x < left + width; x++) {
            pixels.writeUInt32BE(0x232323ff, (y * 64 + x) * 4);
        }
    }
    // A floating accent should not become the crown.
    pixels.writeUInt32BE(0x232323ff, (4 * 64 + 34) * 4);
    const source = await sharp(pixels, { raw: { width: 64, height: 64, channels: 4 } })
        .png()
        .toBuffer();
    return placeHat(source);
}

await test("the hat follows the silhouette, including transparent avatars", async () => {
    const left = await silhouette(9, 18, 20);
    const right = await silhouette(35, 27, 20, true);
    assert(left.x < 64 && right.x > 64);
    assert.equal(right.y - left.y, 18);
    assert.equal(left.size, right.size);
    const wide = await silhouette(10, 24, 44);
    assert(wide.size > left.size);
    // The brim overlaps the subject and the peak has room above it.
    assert(wide.y + wide.size * 0.2 > 48);
    assert(wide.y - wide.size * 0.33 > 0);
});

await test("tight crops, uniform backgrounds and tiny marks get a centered hat", async () => {
    const fallback = await silhouette(0, 0, 0);
    assert(Math.abs(fallback.x - 64) < 8);
    assert(fallback.y < 40);
    assert.deepEqual(await silhouette(4, 0, 52), fallback);
    assert.deepEqual(await silhouette(26, 20, 3), fallback);
});
