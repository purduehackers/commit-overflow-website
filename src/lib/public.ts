import { createHash } from "node:crypto";
import { eq, and, desc } from "drizzle-orm";
import { database } from "./db";
import { projects, updates, type Project, type Post } from "./schema";
import { SEASON, days, dayStats } from "./dates";
export type Listing = Pick<
    Project,
    | "displayName"
    | "handle"
    | "avatarHash"
    | "mentions"
    | "title"
    | "description"
    | "url"
    | "thread"
    | "coverVersion"
    | "created"
> & {
    posts: Post[];
    counts: number[];
    stats: ReturnType<typeof dayStats>;
    latest: number;
    firstImage?: string;
};
async function loadProjects(handle?: string) {
    const db = database();
    const visible = and(
        eq(projects.season, SEASON),
        eq(projects.retired, false),
        handle ? eq(projects.handle, handle) : undefined,
    );
    const [rows, entries] = await Promise.all([
        db
            .select({
                handle: projects.handle,
                displayName: projects.displayName,
                avatarHash: projects.avatarHash,
                mentions: projects.mentions,
                title: projects.title,
                description: projects.description,
                url: projects.url,
                thread: projects.thread,
                coverVersion: projects.coverVersion,
                created: projects.created,
            })
            .from(projects)
            .where(visible),
        db
            .select({ post: updates })
            .from(updates)
            .innerJoin(projects, eq(projects.thread, updates.thread))
            .where(visible)
            .orderBy(desc(updates.posted), desc(updates.message)),
    ]);
    const byThread = new Map<string, Post[]>();
    for (const { post } of entries) {
        const list = byThread.get(post.thread) ?? [];
        list.push(post);
        byThread.set(post.thread, list);
    }
    return rows.map((project) => ({ project, posts: byThread.get(project.thread) ?? [] }));
}
export async function listings(handle?: string): Promise<Listing[]> {
    return (await loadProjects(handle))
        .map(({ project: row, posts }) => {
            const counts = days.map((d) => posts.filter((p) => p.day === d).length);
            return {
                ...row,
                posts,
                counts,
                stats: dayStats(posts.map((p) => p.day)),
                latest: posts[0]?.posted ?? row.created,
                firstImage: posts.flatMap((p) => p.attachments).find((a) => a.type === "image")
                    ?.url,
            };
        })
        .sort((a, b) => b.latest - a.latest || a.handle.localeCompare(b.handle));
}
export function sample<T extends { thread: string; posts: Pick<Post, "day">[] }>(
    all: T[],
    date: string,
) {
    const rank = (p: T) =>
        createHash("sha256")
            .update(date + ":" + p.thread)
            .digest("hex");
    return all
        .filter((p) => p.posts.some((post) => post.day === date))
        .sort((a, b) => rank(a).localeCompare(rank(b)))
        .slice(0, 3);
}
export const projectHref = (handle: string, day?: string | null) =>
    "/@" + encodeURIComponent(handle) + (day ? "?day=" + day : "");
export const coverUrl = (item: Listing) =>
    item.coverVersion === -1
        ? undefined
        : item.coverVersion > 0
          ? "/api/cover/" + item.handle + "?v=" + item.coverVersion
          : item.firstImage
            ? "/api/cover/" + item.handle + "?v=" + item.latest
            : undefined;
export function query(url: URL, changes: Record<string, string | number | null>) {
    const next = new URL(url);
    for (const [k, v] of Object.entries(changes)) {
        if (v === null || v === "") next.searchParams.delete(k);
        else next.searchParams.set(k, String(v));
    }
    return next.pathname + next.search;
}
export function limit(url: URL, initial: number) {
    const n = Number(url.searchParams.get("limit"));
    return Number.isSafeInteger(n) && n >= initial ? Math.min(n, 5000) : initial;
}

export async function previousProjectHref(handle: string) {
    const project = await database().query.projects.findFirst({
        columns: { handle: true },
        where: and(
            eq(projects.season, SEASON),
            eq(projects.retired, false),
            eq(projects.previousHandle, handle),
        ),
    });
    return project ? projectHref(project.handle) : undefined;
}
