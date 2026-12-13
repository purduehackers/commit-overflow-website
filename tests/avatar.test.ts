import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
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
