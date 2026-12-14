import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ID } from "./auth";
import { database, required } from "./db";
import { account } from "./schema";

const resource = "https://id.purduehackers.com/api/directory";
const directoryPage = z.object({
    users: z.array(
        z.object({
            sub: z.string(),
            preferred_username: z.string().nullish(),
            name: z.string().nullish(),
            discord_id: z
                .string()
                .regex(/^\d{15,22}$/)
                .nullable(),
            banned: z.boolean().nullable().optional(),
        }),
    ),
    next_cursor: z.string().nullable(),
});
let grant: { value: string; until: number } | undefined;
async function accessToken() {
    if (grant && grant.until > Date.now()) return grant.value;
    const client = process.env.ID_DIRECTORY_CLIENT_ID;
    const id = client || required("ID_CLIENT_ID");
    const secret = required(client ? "ID_DIRECTORY_CLIENT_SECRET" : "ID_CLIENT_SECRET");
    const response = await fetch(ID + "/oauth2/token", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(6000),
        headers: { Authorization: "Basic " + Buffer.from(id + ":" + secret).toString("base64") },
        body: new URLSearchParams({
            grant_type: "client_credentials",
            resource,
            scope: "directory:roles directory:discord",
        }),
    });
    if (!response.ok) throw new Error("ID directory grant unavailable");
    const { access_token, expires_in } = z
        .object({ access_token: z.string().min(1), expires_in: z.number().optional() })
        .parse(await response.json());
    grant = {
        value: access_token,
        until: Date.now() + Math.max(0, (expires_in ?? 60) - 30) * 1000,
    };
    return access_token;
}
// Directory v1 can filter by Discord ID but not by subject. Discard unrelated rows immediately.
export async function directoryUser(sub: string | undefined, knownId?: string) {
    const token = await accessToken();
    const url = new URL(resource + "/users");
    url.searchParams.set("limit", knownId ? "2" : "500");
    if (knownId) url.searchParams.set("discord_id", knownId);
    const seen = new Set<string>();
    while (!seen.has(url.href)) {
        seen.add(url.href);
        const res = await fetch(url, {
            redirect: "error",
            cache: "no-store",
            signal: AbortSignal.timeout(6000),
            headers: { authorization: "Bearer " + token },
        });
        if (!res.ok) {
            grant = undefined;
            throw new Error("ID directory unavailable");
        }
        const page = directoryPage.parse(await res.json());
        const match = page.users.find(
            (row) =>
                !row.banned &&
                (!sub || row.sub === sub) &&
                (!knownId || row.discord_id === knownId),
        );
        if (match) return match;
        if (!page.next_cursor) return null;
        url.searchParams.set("cursor", page.next_cursor);
    }
    throw new Error("Invalid directory pagination");
}
export type Person = z.infer<typeof directoryPage>["users"][number];

export async function identityFor(userId: string) {
    const [identity] = await database()
        .select({ sub: account.accountId })
        .from(account)
        .where(and(eq(account.userId, userId), eq(account.providerId, "purduehackers")));
    return identity;
}

// The teaser runs before any projects exist. Resolve only the signed-in ID subject.
export async function linkedDiscord(userId: string, lookup = directoryUser) {
    const identity = await identityFor(userId);
    if (!identity?.sub) throw new Error("Missing ID account");
    const person = await lookup(identity.sub);
    if (!person || person.banned || person.sub !== identity.sub) throw new Error("ID unavailable");
    return person.discord_id;
}
