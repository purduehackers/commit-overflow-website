import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { makeCover, makePfp } from "../src/lib/cover";
import { discordAvatarUrl, pixelAvatar } from "../src/lib/avatar";

await test("Discord avatar sources match the previous season including animation and default accounts", () => {
    const id = "800000000000000001",
        hash = "a".repeat(32);
    assert.equal(
        discordAvatarUrl(id, hash),
        `https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=16`,
    );
    assert.equal(
        discordAvatarUrl(id, "a_" + hash),
        `https://cdn.discordapp.com/avatars/${id}/a_${hash}.gif?size=16`,
    );
    assert.equal(
        discordAvatarUrl(id, null),
        `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(id) >> 22n) % 6}.png`,
    );
});

await test("avatars retain the previous season's exact 4×4 nearest-neighbor pixels", async () => {
    const bytes = Buffer.from(Array.from({ length: 16 * 16 * 3 }, (_, i) => (i * 41) % 251));
    const input = await sharp(bytes, { raw: { width: 16, height: 16, channels: 3 } })
        .png()
        .toBuffer();
    const output = await pixelAvatar(new Uint8Array(input).buffer);
    const info = await sharp(output).metadata();
    assert.deepEqual([info.width, info.height, info.format], [4, 4, "png"]);
    const legacy = await sharp(input)
        .resize(4, 4, { kernel: sharp.kernel.nearest })
        .png()
        .toBuffer();
    assert.deepEqual(Buffer.from(output), legacy);
});

await test("the PFP uses a static Discord frame and knits it in the palette with Atkinson", async () => {
    const id = "800000000000000001",
        hash = "a_" + "b".repeat(32);
    assert.equal(
        discordAvatarUrl(id, hash, 512),
        `https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=512`,
    );
    // Flat panels: mid gray, dark gray, black, white.
    const source = Buffer.alloc(512 * 512);
    for (let y = 0; y < 512; y++) {
        source.fill([204, 53, 0, 255][Math.floor(y / 128)], y * 512, (y + 1) * 512);
    }
    const input = await sharp(source, { raw: { width: 512, height: 512, channels: 1 } })
        .png()
        .toBuffer();
    const pfp = await makePfp(input);
    const { data, info } = await sharp(pfp)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height, info.channels], [512, 512, 3]);
    assert.equal((await sharp(pfp).metadata()).format, "png");
    const palette = [0x0d0d0d, 0x205c34, 0x46bd66, 0xa4ffbb];
    const color = (x: number, y: number) => data.readUIntBE((y * 512 + x) * 3, 3);
    for (let y = 0; y < 512; y++)
        for (let x = 0; x < 512; x++) assert.ok(palette.includes(color(x, y)));
    // A solid panel is one color of stitch, so the knit V repeats exactly:
    // seams one step darker, highlights one step lighter, clamped to the palette.
    const stitch = [
        "#+#..#+#",
        "##+#.#+#",
        ".##+#+#.",
        ".###.##.",
        "..##.#..",
        "#..#.#.#",
        "+#....#+",
    ];
    // Each pattern pixel covers 2×2 output pixels, so a stitch is 16×14.
    const knit = (base: number, x: number, y: number) => {
        const c = stitch[Math.floor((y % 14) / 2)][Math.floor((x % 16) / 2)];
        return palette[Math.min(3, Math.max(0, base + (c === "." ? -1 : c === "+" ? 1 : 0)))];
    };
    for (let x = 0; x < 512; x++) {
        for (let y = 294; y < 378; y++) assert.equal(color(x, y), knit(0, x, y));
        for (let y = 420; y < 512; y++) assert.equal(color(x, y), knit(3, x, y));
    }
    // The mid-gray panel dithers between neighboring steps instead of one flat color.
    const mid = new Set<number>();
    for (let y = 28; y < 112; y += 14) for (let x = 0; x < 512; x += 16) mid.add(color(x, y));
    assert.ok(mid.size > 1);
    const cover = await makeCover(input);
    const meta = await sharp(cover).metadata();
    assert.deepEqual([meta.width, meta.height], [520, 274]);
});
