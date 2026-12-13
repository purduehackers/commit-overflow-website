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

await test("the PFP uses a static Discord frame and embeds the winter crosshatch in the PNG", async () => {
    const id = "800000000000000001",
        hash = "a_" + "b".repeat(32);
    assert.equal(
        discordAvatarUrl(id, hash, 512),
        `https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=512`,
    );
    // Flat panels expose the pattern even without detail in the source image.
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
    const color = (x: number, y: number) => data.readUIntBE((y * 512 + x) * 3, 3);
    for (let y = 0; y < 48; y++) {
        for (let x = 0; x < 48; x++) {
            const col = Math.floor(x / 6),
                row = Math.floor(y / 6);
            const stitch = col === row || (col + row) % 8 === 0 || (col % 4 === 0 && row % 4 === 0);
            assert.equal(color(x, y), stitch ? 0x46bd66 : 0xa4ffbb);
            assert.equal(color(x + 48, y + 48), color(x, y));
        }
    }
    const shadows = new Set(Array.from({ length: 48 }, (_, x) => color(x, 144)));
    assert.deepEqual(shadows, new Set([0x0d0d0d, 0x205c34]));
    assert.equal(color(0, 310), 0x0d0d0d);
    assert.equal(color(0, 400), 0xa4ffbb);
    const cover = await makeCover(input);
    const meta = await sharp(cover).metadata();
    assert.deepEqual([meta.width, meta.height], [520, 274]);
});
