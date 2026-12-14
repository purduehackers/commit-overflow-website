import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import { createRequire } from "node:module";
import { test } from "node:test";
import { pfpTarget } from "../src/lib/pfp-target";

await test("ID return links carry just one normalized Discord username", () => {
    const target = (query: string) => pfpTarget(new URLSearchParams(query));
    assert.deepEqual(target("authError=1"), { username: undefined, query: "" });
    assert.deepEqual(target("username=%40Snow_Pal.1&next=https://example.org"), {
        username: "snow_pal.1",
        query: "?username=snow_pal.1",
    });
    for (const value of [
        "",
        "a",
        "x".repeat(33),
        "a..b",
        "a/b",
        "foo%26next=bar",
        "ok&username=other",
    ]) {
        assert.deepEqual(target("username=" + value), { username: null, query: "?username=" });
    }
});

await test("the signed lookup restricts username searches to exact Purdue Hackers members", async (t) => {
    const lookup: RequestListener = createRequire(import.meta.url)(
        "../integrations/discord-avatar/index.cjs",
    );
    const server = createServer(lookup).listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const endpoint = `http://127.0.0.1:${address.port}/api/avatar`;
    const localFetch = globalThis.fetch;
    const key = randomBytes(32).toString("hex");
    const original = process.env.PFP_PREVIEW_KEY;
    process.env.PFP_PREVIEW_KEY = key;
    t.after(() => {
        if (original === undefined) delete process.env.PFP_PREVIEW_KEY;
        else process.env.PFP_PREVIEW_KEY = original;
    });

    const viewer = { id: "800000000000000001", username: "viewer", avatar: null };
    const target = { id: "800000000000000002", username: "snow", avatar: "c".repeat(32) };
    const guild = "https://discord.com/api/v10/guilds/772576325897945119/members";
    let viewerStatus = "member";
    let hits = [
        { user: viewer, nick: "snow", pending: false },
        { user: { ...target, username: "snowflake" }, nick: "", pending: false },
    ];
    const calls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
        calls.push(url);
        if (url === "https://discord.com/api/v10/users/" + viewer.id) return Response.json(viewer);
        if (url === guild + "/" + viewer.id) {
            if (viewerStatus === "absent") return new Response(null, { status: 404 });
            return Response.json({ user: viewer, pending: viewerStatus === "pending" });
        }
        if (url === guild + "/search?query=snow&limit=1000") return Response.json(hits);
        return new Response(null, { status: 400 });
    });
    function request(username?: string, signedName = username) {
        const time = String(Date.now());
        const message = signedName
            ? `member.${viewer.id}.${time}.${signedName}`
            : `avatar.${viewer.id}.${time}`;
        return localFetch(endpoint, {
            method: "POST",
            headers: {
                "x-discord-id": viewer.id,
                "x-commit-time": time,
                "x-commit-signature": createHmac("sha256", key).update(message).digest("hex"),
                ...(username && { "x-discord-username": username }),
            },
        });
    }
    assert.equal((await request("snow", "other")).status, 401);
    assert.equal((await request("snow", "")).status, 401);
    assert.equal(calls.length, 0);
    assert.deepEqual(await (await request()).json(), { id: viewer.id, avatar: null });
    for (viewerStatus of ["pending", "absent"]) {
        assert.equal((await request("snow")).status, 403);
        assert.equal(calls.at(-1), guild + "/" + viewer.id);
    }
    viewerStatus = "member";
    assert.equal((await request("snow")).status, 404);
    hits.push({ user: target, nick: "Snowman", pending: true });
    assert.equal((await request("snow")).status, 404);
    const exact = { user: target, nick: "Snowman", pending: false };
    hits.push(exact);
    const match = await request("snow");
    assert.equal(match.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await match.json(), { id: target.id, avatar: target.avatar });
    hits = [exact, exact];
    assert.equal((await request("snow")).status, 404);
});
