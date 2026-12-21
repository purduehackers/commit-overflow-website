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

await test("the PFP uses a static Discord frame and Atkinson-dithers it in 4×4 blocks", async () => {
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
    for (let y = 0; y < 512; y++) {
        for (let x = 0; x < 512; x++) {
            assert.ok(palette.includes(color(x, y)));
            // Every pixel matches the top-left of its 4×4 block.
            assert.equal(color(x, y), color(x & ~3, y & ~3));
        }
    }
    // Solid black and white stay solid; mid gray dithers between neighboring steps.
    for (let x = 0; x < 512; x += 4) {
        for (let y = 272; y < 376; y += 4) assert.equal(color(x, y), palette[0]);
        for (let y = 400; y < 512; y += 4) assert.equal(color(x, y), palette[3]);
    }
    const mid = new Set<number>();
    for (let y = 16; y < 112; y += 4) for (let x = 0; x < 512; x += 4) mid.add(color(x, y));
    assert.deepEqual(mid, new Set([palette[2], palette[3]]));
});

await test("covers use the same Atkinson palette as the PFP generator", async () => {
    const source = Buffer.alloc(520 * 274);
    for (let y = 0; y < 274; y++) {
        source.fill([204, 53, 0, 255][Math.min(3, Math.floor(y / 68))], y * 520, (y + 1) * 520);
    }
    const input = await sharp(source, { raw: { width: 520, height: 274, channels: 1 } })
        .png()
        .toBuffer();
    const cover = await makeCover(input);
    const { data, info } = await sharp(cover)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height, info.channels], [520, 274, 3]);
    assert.equal((await sharp(cover).metadata()).format, "png");
    const palette = [0x0d0d0d, 0x205c34, 0x46bd66, 0xa4ffbb];
    const color = (x: number, y: number) => data.readUIntBE((y * 520 + x) * 3, 3);
    for (let y = 0; y < 274; y++)
        for (let x = 0; x < 520; x++) assert.ok(palette.includes(color(x, y)));
    // Solid black and white stay solid; mid gray dithers between neighboring steps.
    for (let x = 0; x < 520; x++) {
        assert.equal(color(x, 160), palette[0]);
        assert.equal(color(x, 240), palette[3]);
    }
    const mid = new Set<number>();
    for (let y = 8; y < 52; y++) for (let x = 0; x < 520; x++) mid.add(color(x, y));
    assert.deepEqual(mid, new Set([palette[2], palette[3]]));
});
