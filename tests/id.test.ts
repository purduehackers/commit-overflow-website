import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { SignJWT, generateKeyPair, exportJWK } from "jose";
import { migrate } from "drizzle-orm/libsql/migrator";
import { database } from "../src/lib/db";
import { createAuth } from "../src/lib/auth";
import { linkedDiscord } from "../src/lib/directory";

function cookies(res: Response) {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}
await test("ID sign-in uses PKCE, checks the signed subject and creates a database session", async (t) => {
    const origin = "http://localhost:4321";
    const temp = mkdtempSync(join(tmpdir(), "co-id-"));
    Object.assign(process.env, {
        TURSO_DATABASE_URL: "file:" + join(temp, "test.db"),
        BETTER_AUTH_URL: origin,
        BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
        ID_CLIENT_ID: "test-client",
        ID_CLIENT_SECRET: "test-secret",
    });
    const db = database();
    t.after(() => {
        db.$client.close();
        rmSync(temp, { recursive: true });
    });
    await migrate(db, { migrationsFolder: "./migrations" });
    const { publicKey, privateKey } = await generateKeyPair("EdDSA");
    const key = { ...(await exportJWK(publicKey)), kid: "demo", alg: "EdDSA" };
    const person = {
        sub: "id-subject",
        name: "Test Builder",
        email: "builder@example.test",
        email_verified: true,
    };
    let issuer = "",
        nonce = "",
        challenge = "",
        exchange = false;
    const server = createServer(async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/.well-known/openid-configuration")
            return res.end(
                JSON.stringify({
                    issuer,
                    authorization_endpoint: issuer + "/authorize",
                    token_endpoint: issuer + "/token",
                    jwks_uri: issuer + "/jwks",
                    userinfo_endpoint: issuer + "/userinfo",
                    id_token_signing_alg_values_supported: ["EdDSA"],
                }),
            );
        if (req.url === "/jwks") return res.end(JSON.stringify({ keys: [key] }));
        if (req.url === "/userinfo") return res.end(JSON.stringify(person));
        if (req.url === "/token") {
            let data = "";
            for await (const chunk of req) data += String(chunk);
            const params = new URLSearchParams(data);
            exchange =
                params.get("code") === "code123" &&
                !!challenge &&
                createHash("sha256")
                    .update(params.get("code_verifier") ?? "")
                    .digest("base64url") === challenge &&
                req.headers.authorization ===
                    "Basic " + Buffer.from("test-client:test-secret").toString("base64");
            const token = await new SignJWT({ ...person, nonce })
                .setProtectedHeader({ alg: "EdDSA", kid: "demo" })
                .setAudience("test-client")
                .setIssuer(issuer)
                .setIssuedAt()
                .setExpirationTime("5m")
                .sign(privateKey);
            return res.end(
                JSON.stringify({
                    id_token: token,
                    access_token: "example",
                    token_type: "Bearer",
                    expires_in: 300,
                }),
            );
        }
        res.writeHead(404).end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const address = server.address();
    assert(address && typeof address !== "string");
    issuer = "http://127.0.0.1:" + address.port;
    const auth = createAuth(issuer);
    const login = await auth.handler(
        new Request(origin + "/api/auth/sign-in/social", {
            method: "POST",
            headers: { origin, "Content-Type": "application/json" },
            body: JSON.stringify({ provider: "purduehackers", callbackURL: "/pfp-generator" }),
        }),
    );
    assert.equal(login.status, 200);
    const params = new URL((await login.json()).url).searchParams;
    assert.equal(params.get("redirect_uri"), origin + "/api/auth/callback/purduehackers");
    assert.equal(params.get("code_challenge_method"), "S256");
    nonce = params.get("nonce") ?? "";
    challenge = params.get("code_challenge") ?? "";
    const callback = new URL(params.get("redirect_uri")!);
    callback.searchParams.set("state", params.get("state")!);
    callback.searchParams.set("code", "code123");
    callback.searchParams.set("iss", issuer);
    const done = await auth.handler(new Request(callback, { headers: { cookie: cookies(login) } }));
    assert.equal(
        new URL(done.headers.get("location")!, origin).pathname,
        "/pfp-generator",
        done.headers.get("location") ?? "No redirect",
    );
    assert(exchange);
    const session = await auth.api.getSession({ headers: new Headers({ cookie: cookies(done) }) });
    assert(session?.user.id);
    assert.equal(session.user.email, person.email);
    const link = await db.query.account.findFirst();
    assert.equal(link?.accountId, person.sub);
    assert.equal(link?.providerId, "purduehackers");
    assert.equal(
        await linkedDiscord(session.user.id, async (sub) => ({ sub: sub!, discord_id: null })),
        null,
    );
    assert.equal(
        await linkedDiscord(session.user.id, async (sub) => {
            assert.equal(sub, person.sub);
            return { sub: person.sub, discord_id: "800000000000000000" };
        }),
        "800000000000000000",
    );
});
