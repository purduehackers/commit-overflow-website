import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ID } from "./auth";
import { database, required } from "./db";
import { SEASON } from "./dates";
import { account, projects, type Project } from "./schema";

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
async function directoryUser(sub: string | undefined, knownId?: string) {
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
type Person = z.infer<typeof directoryPage>["users"][number];
export function directoryProfile(person: Person) {
    const handle = person.preferred_username?.trim().toLowerCase();
    if (person.banned || !person.discord_id || !handle || !/^[a-z0-9]{3,16}$/.test(handle)) return;
    return {
        sub: person.sub,
        discordId: person.discord_id,
        handle,
        displayName: person.name?.trim() || null,
    };
}
export type DirectoryProfile = NonNullable<ReturnType<typeof directoryProfile>>;
export async function profileForDiscord(id: string) {
    const person = await directoryUser(undefined, id);
    return person ? directoryProfile(person) : undefined;
}
export function changedProfile(project: Project, profile?: DirectoryProfile) {
    if (
        !profile ||
        profile.discordId !== project.discordId ||
        (project.subject && project.subject !== profile.sub)
    )
        return;
    if (profile.handle === project.handle && profile.displayName === project.displayName) return;
    return {
        handle: profile.handle,
        displayName: profile.displayName,
        previousHandle: profile.handle === project.handle ? project.previousHandle : project.handle,
    };
}
export type Match =
    | { state: "linked"; project: Project; subject: string }
    | { state: "unconnected" | "no-thread" | "conflict" | "unavailable" };
async function identityFor(userId: string) {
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

export async function matchProject(userId: string, lookup = directoryUser): Promise<Match> {
    const db = database();
    const identity = await identityFor(userId);
    if (!identity) return { state: "unavailable" };
    const owned = await db.query.projects.findFirst({
        where: and(eq(projects.season, SEASON), eq(projects.subject, identity.sub)),
    });
    let person;
    try {
        person = await lookup(identity.sub, owned?.discordId);
    } catch {
        return { state: "unavailable" };
    }
    if (!person?.discord_id) return { state: "unconnected" };
    const discord = person.discord_id;
    if (owned && owned.discordId !== discord) return { state: "conflict" };
    const project =
        owned ??
        (await db.query.projects.findFirst({
            where: and(eq(projects.season, SEASON), eq(projects.discordId, discord)),
        }));
    if (!project || project.retired) return { state: "no-thread" };
    if (project.subject && project.subject !== identity.sub) return { state: "conflict" };
    // Someone can connect Discord in ID after starting their thread.
    const changes = changedProfile(project, directoryProfile(person));
    if (changes) {
        const [updated] = await db
            .update(projects)
            .set(changes)
            .where(
                and(
                    eq(projects.thread, project.thread),
                    eq(projects.retired, false),
                    eq(projects.discordId, discord),
                    eq(projects.handle, project.handle),
                ),
            )
            .returning();
        if (!updated) return { state: "unavailable" };
        return { state: "linked", project: updated, subject: identity.sub };
    }
    return { state: "linked", project, subject: identity.sub };
}

// Public pages need only a local check to display the edit link. /me revalidates with ID.
export async function claimedProject(userId: string) {
    const [owned] = await database()
        .select({
            thread: projects.thread,
            handle: projects.handle,
            avatarHash: projects.avatarHash,
        })
        .from(account)
        .innerJoin(projects, eq(account.accountId, projects.subject))
        .where(
            and(
                eq(account.providerId, "purduehackers"),
                eq(account.userId, userId),
                eq(projects.season, SEASON),
                eq(projects.retired, false),
            ),
        );
    return owned;
}
