import { and, eq } from "drizzle-orm";
import { database } from "./db";
import { SEASON } from "./dates";
import { directoryUser, identityFor, type Person } from "./directory";
import { account, projects, type Project } from "./schema";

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
