import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createContext } from "astro/middleware";
import { migrate } from "drizzle-orm/libsql/migrator";
import { database } from "../src/lib/db";
import { forum, guild } from "../src/lib/discord";
import { POST } from "../src/pages/api/discord";

function signed(key: string, payload: unknown, now = Date.now()) {
    const body = JSON.stringify(payload);
    const signature = createHmac("sha256", key)
        .update(now + "." + body)
        .digest("hex");
    const request = new Request("https://commit.purduehackers.com/api/discord", {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "x-commit-time": String(now),
            "x-commit-signature": signature,
        },
        body,
    });
    return POST(createContext({ request, defaultLocale: "en", locals: { user: null } }));
}

await test("only the gateway can change Discord snapshots", async (t) => {
    const root = mkdtempSync(join(tmpdir(), "co-reader-"));
    const gateway = randomBytes(32).toString("hex");
    const reader = randomBytes(32).toString("hex");
    process.env.TURSO_DATABASE_URL = "file:" + join(root, "db");
    process.env.COMMIT_OVERFLOW_SECRET = gateway;
    delete process.env.COMMIT_OVERFLOW_READER_SECRET;
    const db = database();
    t.after(() => {
        db.$client.close();
        rmSync(root, { recursive: true });
    });
    await migrate(db, { migrationsFolder: "./migrations" });
    const owner = "800000000000000001";
    const profile = { action: "profile", owner };
    const community = { action: "community" };
    const view = { action: "view", owner };
    const frame = {
        owner,
        guild,
        forum,
        thread: "900000000000000001",
        observed: Date.now(),
        created: Date.now(),
        title: "Temporary project",
        posts: [],
        deleted: true,
    };
    assert.equal((await signed(reader, community)).status, 401);
    assert.equal((await signed(gateway, view)).status, 200);
    process.env.COMMIT_OVERFLOW_READER_SECRET = reader;
    for (const key of [gateway, reader]) {
        const project = await signed(key, profile);
        assert.equal(project.status, 200);
        assert.equal(await project.json(), null);
        const totals = await signed(key, community);
        assert.equal(totals.status, 200);
        assert.equal(totals.headers.get("cache-control"), "no-store");
        assert.equal((await totals.json()).projects, 0);
    }
    assert.equal((await signed(reader, community, Date.now() - 301000)).status, 401);
    assert.equal((await signed(reader, view)).status, 403);
    assert.equal((await signed(reader, { ...profile, ...frame })).status, 403);
    assert.equal((await signed(reader, frame)).status, 403);
    assert.equal(await db.query.projects.findFirst(), undefined);
    assert.equal((await signed(gateway, frame)).status, 200);
    assert.equal((await db.query.projects.findFirst())?.retired, true);

    process.env.COMMIT_OVERFLOW_READER_SECRET = gateway;
    assert.equal((await signed(gateway, frame)).status, 503);
});
