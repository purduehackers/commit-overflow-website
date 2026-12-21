import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { migrate } from "drizzle-orm/libsql/migrator";
import { database } from "../src/lib/db";
import { forum, guild, ingest, mirrorSnapshot, snapshot } from "../src/lib/discord";
import { blobPath, mirror, orphans, savedFiles, stored, type Store } from "../src/lib/media";
import { updates } from "../src/lib/schema";

const BASE = "https://abc123.public.blob.vercel-storage.com/";
const discordUrl = (id: string, name = "photo.jpg") =>
    `https://cdn.discordapp.com/attachments/900000000000000001/${id}/${name}?ex=1&is=2&hm=3`;
function fakeStore(options: { slow?: Set<string>; missing?: Set<string> } = {}) {
    const blobs = new Map<string, string>();
    const calls = { downloads: [] as string[], removed: [] as string[] };
    const store: Store = {
        exists: async (pathname) => (blobs.has(pathname) ? BASE + pathname : undefined),
        download: async (url) => {
            calls.downloads.push(url);
            if ([...(options.missing ?? [])].some((id) => url.includes(id)))
                return new Response(null, { status: 404 });
            if ([...(options.slow ?? [])].some((id) => url.includes(id)))
                await new Promise((resolve) => setTimeout(resolve, 100));
            return new Response("bytes", { headers: { "content-type": "image/jpeg" } });
        },
        upload: async (pathname, body, type) => {
            assert.equal(type, "image/jpeg");
            blobs.set(pathname, await new Response(body).text());
            return BASE + pathname;
        },
        remove: async (urls) => {
            calls.removed.push(...urls);
        },
    };
    return { store, blobs, calls };
}

await test("Blob paths come only from Discord attachment URLs", () => {
    assert.deepEqual(blobPath("1", "2", discordUrl("900000000000000009", "my%20shot (1).png")), {
        id: "900000000000000009",
        pathname: "attachments/1/2/900000000000000009/my-shot-1-.png",
    });
    assert.equal(blobPath("1", "2", "https://example.com/attachments/1/2/x.png"), undefined);
    assert(stored(BASE + "attachments/1/2/3/x.png"));
    assert(!stored("https://evil.example/attachments/x.png"));
});

await test("copies new files, reuses saved ones and falls back to Discord when slow or missing", async () => {
    const { store, calls, blobs } = fakeStore({
        slow: new Set(["900000000000000013"]),
        missing: new Set(["900000000000000014"]),
    });
    const file = (id: string) => ({ url: discordUrl(id), alt: "x", type: "image" as const });
    const known = new Map([
        ["900000000000000011", BASE + "attachments/t/m/900000000000000011/photo.jpg"],
    ]);
    const { posts, pending } = await mirror(
        "t",
        [
            {
                message: "m",
                attachments: [
                    file("900000000000000011"),
                    file("900000000000000012"),
                    file("900000000000000013"),
                    file("900000000000000014"),
                ],
            },
        ],
        known,
        store,
        50,
    );
    const [saved, fresh, slow, missing] = posts[0].attachments;
    assert.deepEqual(saved, {
        ...file("900000000000000011"),
        url: known.get("900000000000000011"),
        source: "900000000000000011",
    });
    assert.equal(fresh.url, BASE + "attachments/t/m/900000000000000012/photo.jpg");
    assert.equal(fresh.source, "900000000000000012");
    assert.equal(slow.url, file("900000000000000013").url);
    assert.equal(slow.source, undefined);
    assert.equal(missing.url, file("900000000000000014").url);
    assert.equal(calls.downloads.length, 3);
    await pending;
    // The slow copy finishes in the background, so the next sync finds it without downloading.
    assert(blobs.has("attachments/t/m/900000000000000013/photo.jpg"));
    const again = await mirror(
        "t",
        [{ message: "m", attachments: [file("900000000000000013")] }],
        new Map(),
        store,
        50,
    );
    assert.equal(
        again.posts[0].attachments[0].url,
        BASE + "attachments/t/m/900000000000000013/photo.jpg",
    );
    assert.equal(calls.downloads.length, 3);
});

await test("resyncs store Blob URLs and report files removed from the feed", async (t) => {
    const root = mkdtempSync(join(tmpdir(), "co-media-"));
    process.env.TURSO_DATABASE_URL = "file:" + join(root, "db");
    const db = database();
    t.after(() => {
        db.$client.close();
        rmSync(root, { recursive: true });
    });
    await migrate(db, { migrationsFolder: "./migrations" });
    const owner = "800000000000000001",
        thread = "900000000000000001";
    const created = Date.parse("2026-12-21T16:12:00Z");
    const post = (message: string, attachment: string) => ({
        message,
        author: owner,
        content: "update",
        posted: created + 1000,
        replies: 0,
        attachments: [{ url: discordUrl(attachment), alt: "x", type: "image" }],
    });
    const frame = (observed: number, posts: ReturnType<typeof post>[]) =>
        snapshot.parse({ owner, thread, forum, guild, created, observed, title: "Plotter", posts });
    const { store, calls } = fakeStore();
    const sync = async (data: ReturnType<typeof frame>) => {
        const removed: string[] = [];
        const mirrored = await mirrorSnapshot(data, store);
        await mirrored.pending;
        const result = await ingest(mirrored.data, undefined, (urls) => removed.push(...urls));
        return { result, removed };
    };
    // A post after the season ends is never copied.
    const early = {
        ...post("900000000000000007", "900000000000000027"),
        posted: Date.parse("2027-01-12T11:00:00Z"),
    };
    const first = await sync(
        frame(created + 2000, [
            post("900000000000000005", "900000000000000025"),
            post("900000000000000006", "900000000000000026"),
            early,
        ]),
    );
    assert.equal(first.result.state, "ok");
    assert.deepEqual(first.removed, []);
    assert.equal(calls.downloads.length, 2);
    const rows = await db.select().from(updates);
    assert(rows.every((r) => r.attachments.every((f) => stored(f.url) && f.source)));
    // The bot resends a fresh Discord URL. The site keeps the saved copy and drops the unmarked post.
    const second = await sync(
        frame(created + 3000, [post("900000000000000005", "900000000000000025")]),
    );
    assert.equal(calls.downloads.length, 2);
    assert.deepEqual(second.removed, [
        BASE + "attachments/900000000000000001/900000000000000006/900000000000000026/photo.jpg",
    ]);
    const [row] = await db.select().from(updates);
    assert.equal(
        row.attachments[0].url,
        BASE + "attachments/900000000000000001/900000000000000005/900000000000000025/photo.jpg",
    );
    const gone = await sync({ ...frame(created + 4000, []), deleted: true });
    assert.deepEqual(gone.removed, [row.attachments[0].url]);
});

await test("orphans ignore Discord URLs and files still referenced", () => {
    const a = { attachments: [{ url: BASE + "attachments/a", alt: "", type: "image" as const }] };
    const b = {
        attachments: [{ url: discordUrl("900000000000000001"), alt: "", type: "image" as const }],
    };
    assert.deepEqual(orphans([a, b], [a]), []);
    assert.deepEqual(orphans([a, b], []), [BASE + "attachments/a"]);
    assert.deepEqual(savedFiles([a, b]).size, 0);
});
