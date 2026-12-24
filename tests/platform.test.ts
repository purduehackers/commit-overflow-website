import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { migrate } from "drizzle-orm/libsql/migrator";
import sharp from "sharp";
import { database } from "../src/lib/db";
import { linkedDiscord } from "../src/lib/directory";
import {
    snapshot,
    ingest,
    validSignature,
    forum,
    guild,
    publicProgress,
    announcementThread,
} from "../src/lib/discord";
import { dayOf, days, dayStats } from "../src/lib/dates";
import {
    changedProfile,
    directoryProfile,
    claimedProject,
    matchProject,
} from "../src/lib/identity";
import { listings, sample, coverUrl, previousProjectHref } from "../src/lib/public";
import { saveProject } from "../src/lib/editor";
import { agentCommunity, agentProfile, communityRequest, profileRequest } from "../src/lib/agent";
import { account, user } from "../src/lib/schema";

await test("6 am in Indianapolis distinguishes late nights from a new day", () => {
    assert.equal(dayOf(Date.parse("2027-01-01T10:59:59Z")), "2026-12-31");
    assert.equal(dayOf(Date.parse("2027-01-01T11:00:00Z")), "2027-01-01");
    // Anything posted before opening day ends counts for Dec 21, including the hour before midnight.
    assert.equal(dayOf(Date.parse("2026-12-21T03:00:00Z")), "2026-12-21");
    assert.equal(dayOf(Date.parse("2026-12-21T04:59:59Z")), "2026-12-21");
    assert.equal(dayOf(Date.parse("2026-12-21T05:00:00Z")), "2026-12-21");
    assert.equal(dayOf(Date.parse("2026-12-21T10:59:59Z")), "2026-12-21");
    assert.equal(dayOf(Date.parse("2026-12-22T10:59:59Z")), "2026-12-21");
    assert.equal(dayOf(Date.parse("2026-12-22T11:00:00Z")), "2026-12-22");
    assert.equal(days.length, 22);
    assert.deepEqual(dayStats([days[0], days[0], days[1], days[3]], days[4]), {
        total: 3,
        longest: 2,
        current: 1,
    });
});
await test("the three homepage projects are unique, stable for a date and updated that day", () => {
    const entries = Array.from({ length: 12 }, (_, i) => ({
        thread: String(i),
        posts: [{ day: days[i % 2] }],
    }));
    const result = sample(entries, days[0]);
    assert.equal(new Set(result).size, 3);
    assert(result.every((p) => p.posts[0].day === days[0]));
    assert.deepEqual(sample(entries.reverse(), days[0]), result);
    assert.deepEqual(sample(entries, days[2]), []);
});
await test("signed snapshots reject tampering, old timestamps and invalid signatures", () => {
    const key = randomBytes(32).toString("hex"),
        now = Date.now(),
        stamp = String(now);
    const body = '{"content":"🟩"}';
    const digest = createHmac("sha256", key)
        .update(stamp + "." + body)
        .digest("hex");
    assert(validSignature(body, stamp, digest, key, now));
    assert(!validSignature(body + " ", stamp, digest, key, now));
    assert(!validSignature(body, stamp, digest, key, now + 300001));
    assert(!validSignature(body, stamp, "0".repeat(64), "short", now));
    assert(!validSignature(body, stamp, "z".repeat(64), key, now));
});
await test("Discord snapshot → ID claim → public edit → resync, unmark and deletion", async (t) => {
    const root = mkdtempSync(join(tmpdir(), "co-sync-"));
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
    const post = {
        message: "900000000000000005",
        author: owner,
        content: "It draws!",
        attachments: [
            {
                url: "https://cdn.discordapp.com/attachments/1/2/photo.jpg",
                type: "image",
                alt: "pen plotter",
            },
        ],
        posted: created + 1000,
        replies: 2,
    };
    const frame = snapshot.parse({
        owner,
        thread,
        forum,
        guild,
        created,
        observed: created + 2000,
        title: "Plotter",
        handle: "Tester",
        avatarHash: "1".repeat(32),
        posts: [
            post,
            { ...post, message: thread },
            { ...post, author: "800000000000000002" },
            { ...post, posted: Date.parse("2027-01-12T11:00:00Z") },
        ],
    });
    assert(!snapshot.safeParse({ ...frame, avatarHash: "../x" }).success);
    assert(!snapshot.safeParse({ ...frame, forum: thread }).success);
    assert(
        !snapshot.safeParse({
            ...frame,
            posts: [
                {
                    ...post,
                    attachments: [{ ...post.attachments[0], url: "http://localhost/test" }],
                },
            ],
        }).success,
    );
    assert(!snapshot.safeParse({ ...frame, thread: announcementThread }).success);
    const profile = {
        discordId: owner,
        sub: "subject-one",
        handle: "tester",
        displayName: "Taylor",
    };
    const mentions = {
        users: { [owner]: "Kian" },
        channels: { [thread]: "general" },
        roles: { [guild]: { name: "Organizer", color: "#ffb000" } },
    };
    for (const invalid of [
        { users: { bad: "Kian" } },
        { channels: { [thread]: " " } },
        { roles: { [guild]: { name: "Role", color: "#abc" } } },
    ]) {
        assert(!snapshot.safeParse({ ...frame, mentions: { ...mentions, ...invalid } }).success);
    }
    const result = await ingest(snapshot.parse({ ...frame, mentions }), profile);
    assert.deepEqual(result, {
        state: "ok",
        handle: "tester",
        updates: 1,
        days: 1,
        accepted: [post.message],
    });
    assert.equal((await ingest(frame)).state, "stale");
    assert.equal((await ingest({ ...frame, thread: "900000000000000003" })).state, "duplicate");
    assert.deepEqual(await publicProgress(owner), {
        handle: "tester",
        days: 1,
        updates: 1,
        goal: 10,
    });
    const card = await agentProfile(owner);
    assert(card);
    assert.equal(card.handle, "tester");
    assert.equal(card.page, "https://commit.purduehackers.com/@tester");
    assert.equal(card.avatar, "https://commit.purduehackers.com/api/avatar/tester.png");
    assert.match(card.cover!, /^https:\/\/commit\.purduehackers\.com\/api\/cover\/tester\?v=\d+$/);
    assert.equal(card.coverDithered, true);
    assert.equal(card.updates, 1);
    assert.equal(card.activity.length, days.length);
    assert.deepEqual(card.activity[0], { day: days[0], updates: 1 });
    assert.deepEqual(card.recent[0], {
        message: post.message,
        day: days[0],
        posted: post.posted,
        content: "It draws!",
        link: `https://discord.com/channels/${guild}/${thread}/${post.message}`,
        attachments: 1,
        image: post.attachments[0].url,
    });
    assert.equal(await agentProfile("800000000000000009"), null);
    const community = await agentCommunity();
    assert.equal(community.projects, 1);
    assert.equal(community.builderDays, 1);
    assert.equal(community.updates, 1);
    assert.equal(community.badges, 0);
    assert.deepEqual(community.activity[0], { day: days[0], builders: 1, updates: 1 });
    const [listing] = await listings();
    assert.equal(coverUrl(listing), "/api/cover/tester?v=" + listing.latest);
    assert.equal(listing.counts[0], 1);
    assert.equal(listing.avatarHash, frame.avatarHash);
    assert.equal(listing.displayName, "Taylor");
    assert(!("discordId" in listing));
    const now = new Date();
    for (const id of ["one", "two"]) {
        await db.insert(user).values({
            id,
            name: id,
            email: id + "@example.test",
            emailVerified: true,
            createdAt: now,
            updatedAt: now,
        });
        await db.insert(account).values({
            id,
            accountId: "subject-" + id,
            providerId: "purduehackers",
            userId: id,
            createdAt: now,
            updatedAt: now,
        });
    }
    // This account has no project. ID alone should be sufficient for the PFP generator.
    await assert.rejects(
        linkedDiscord("unknown", async () => null),
        /Missing ID/,
    );
    assert.equal(
        await linkedDiscord("two", async (sub) => {
            assert.equal(sub, "subject-two");
            return { sub: "subject-two", discord_id: "800000000000000002" };
        }),
        "800000000000000002",
    );
    assert.equal(
        await linkedDiscord("two", async () => ({ sub: "subject-two", discord_id: null })),
        null,
    );
    await assert.rejects(
        linkedDiscord("two", async () => ({ sub: "subject-one", discord_id: owner })),
        /unavailable/,
    );
    const match = await matchProject("one", async (sub) => ({
        sub: sub ?? "",
        discord_id: owner,
        preferred_username: "tester",
        name: "Taylor",
    }));
    assert(match.state === "linked");
    const form = new FormData();
    form.set("thread", thread);
    form.set("title", "Pen plotter");
    form.set("description", "Postcards!");
    form.set("url", "javascript:bad");
    assert(await saveProject(match, form));
    form.set("url", "https://example.test/");
    form.set("choice", "upload");
    form.set("cover", new File(["file"], "bad.png"));
    assert(await saveProject(match, form));
    const png = await sharp({
        create: { width: 48, height: 48, channels: 3, background: "#f12200" },
    })
        .png()
        .toBuffer();
    form.set("cover", new File([new Uint8Array(png)], "cover.png"));
    assert.equal(await saveProject(match, form), null);
    const cover = await db.query.covers.findFirst();
    assert(cover);
    const info = await sharp(cover.image).metadata();
    assert.equal(info.format, "png");
    assert.equal(info.width, 520);
    assert.equal(info.height, 274);
    assert.deepEqual(await claimedProject("one"), {
        thread,
        handle: "tester",
        avatarHash: frame.avatarHash,
    });
    assert.equal(await claimedProject("two"), undefined);
    assert.equal(
        (
            await matchProject("two", async (sub) => ({
                sub: sub ?? "",
                discord_id: owner,
                preferred_username: "tester",
                name: "Taylor",
            }))
        ).state,
        "conflict",
    );
    assert.equal((await matchProject("one", async () => null)).state, "unconnected");
    assert.equal(
        (
            await matchProject("one", async () => {
                throw new Error("offline");
            })
        ).state,
        "unavailable",
    );
    await ingest({
        ...frame,
        observed: frame.observed + 1,
        avatarHash: "a_" + "2".repeat(32),
        posts: [{ ...frame.posts[0], content: "Edited" }],
    });
    const [edited] = await listings("tester");
    assert.deepEqual(edited.mentions, mentions);
    assert.equal(edited.title, "Pen plotter");
    assert.equal(edited.avatarHash, "a_" + "2".repeat(32));
    assert.equal(edited.posts[0].content, "Edited");
    assert.equal(edited.posts[0].attachments[0].url, post.attachments[0].url);
    assert.match(coverUrl(edited)!, /^\/api\/cover\/tester/);
    form.set("choice", "remove");
    assert.equal(await saveProject(match, form), null);
    assert.equal(coverUrl((await listings())[0]), undefined);
    const empty = { users: {}, channels: {}, roles: {} };
    await ingest({
        ...frame,
        mentions: empty,
        observed: frame.observed + 2,
        avatarHash: null,
        posts: [],
    });
    assert.equal((await ingest({ ...frame, mentions })).state, "stale");
    assert.deepEqual((await listings())[0].mentions, empty);
    assert.equal((await listings())[0].avatarHash, null);
    const owned = await db.query.projects.findFirst();
    assert(owned);
    assert.equal(changedProfile(owned, { ...profile, sub: "other", handle: "other" }), undefined);
    const newProfile = { ...profile, handle: "maker" };
    await ingest({ ...frame, observed: frame.observed + 3, posts: [] }, newProfile);
    assert.equal(await previousProjectHref("tester"), "/@maker");
    assert.equal((await listings("maker"))[0].title, "Pen plotter");
    assert.equal((await listings())[0].posts.length, 0);
    await ingest({ ...frame, observed: frame.observed + 4, deleted: true });
    assert.deepEqual(await listings(), []);
    assert.equal(await publicProgress(owner), null);
    assert.equal(
        (await ingest({ ...frame, thread: "900000000000000003", observed: frame.observed + 5 }))
            .state,
        "ok",
    );
    assert.equal((await ingest(frame)).state, "stale");
});

await test("agent reads accept only a strict profile or community action", () => {
    assert(profileRequest.safeParse({ action: "profile", owner: "800000000000000001" }).success);
    assert(!profileRequest.safeParse({ action: "profile", owner: "me" }).success);
    assert(
        !profileRequest.safeParse({ action: "profile", owner: "800000000000000001", x: 1 }).success,
    );
    assert(communityRequest.safeParse({ action: "community" }).success);
    assert(
        !communityRequest.safeParse({ action: "community", owner: "800000000000000001" }).success,
    );
});

await test("Directory identity requires a linked, active member and uses their ID handle", () => {
    const row = {
        sub: "subject",
        discord_id: "800000000000000001",
        preferred_username: "ray",
        name: "Ray",
    };
    assert.deepEqual(directoryProfile(row), {
        sub: row.sub,
        discordId: row.discord_id,
        handle: "ray",
        displayName: "Ray",
    });
    assert.equal(directoryProfile({ ...row, discord_id: null }), undefined);
    assert.equal(directoryProfile({ ...row, banned: true }), undefined);
    assert.equal(directoryProfile({ ...row, preferred_username: "../foo" }), undefined);
});
