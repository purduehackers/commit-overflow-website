import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { eq, and, count, countDistinct } from "drizzle-orm";
import { z } from "zod";
import { database } from "./db";
import { changedProfile, type DirectoryProfile } from "./identity";
import { projects, updates, covers } from "./schema";
import { SEASON, dayOf, days, BADGE } from "./dates";
import { orphans, mirror, savedFiles, type Store, blobStore } from "./media";
export const guild = "772576325897945119";
export const forum = process.env.DISCORD_FORUM_ID || "1581759908079214844";
export const discordUrl = (thread = forum, message?: string) =>
    `https://discord.com/channels/${guild}/${thread}${message ? "/" + message : ""}`;
const snow = z.string().regex(/^\d{15,22}$/);
export const viewRequest = z.object({ action: z.literal("view"), owner: snow }).strict();
export async function publicProgress(owner: string) {
    const [found] = await database()
        .select({
            handle: projects.handle,
            updates: count(updates.message),
            days: countDistinct(updates.day),
        })
        .from(projects)
        .leftJoin(updates, eq(projects.thread, updates.thread))
        .where(
            and(
                eq(projects.season, SEASON),
                eq(projects.discordId, owner),
                eq(projects.retired, false),
            ),
        )
        .groupBy(projects.thread);
    return found ? { ...found, goal: BADGE } : null;
}
const attachment = z.object({
    url: z
        .url()
        .max(2048)
        .refine((v) =>
            /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\//.test(v),
        ),
    alt: z.string().max(1024),
    type: z.enum(["image", "video", "file"]),
});
// The pinned announcement is a forum thread, but never a project.
export const announcementThread = "1581764114433450064";
const displayName = z.string().trim().min(1).max(100);
const mentions = z.object({
    users: z.record(snow, displayName),
    channels: z.record(snow, displayName),
    roles: z.record(
        snow,
        z.object({
            name: displayName,
            color: z
                .string()
                .regex(/^#[0-9a-f]{6}$/i)
                .optional(),
        }),
    ),
});
export type Mentions = z.infer<typeof mentions>;
export const snapshot = z.object({
    guild: z.literal(guild),
    forum: z.literal(forum),
    thread: snow.refine((id) => id !== announcementThread),
    owner: snow,
    mentions: mentions.optional(),
    observed: z.number().int().positive(),

    avatarHash: z
        .string()
        .regex(/^(?:a_)?[a-f0-9]{32}$/)
        .nullable()
        .optional(),
    title: z.string().min(1).max(100),
    created: z.number().int().positive(),
    deleted: z.boolean().optional(),
    posts: z
        .array(
            z.object({
                message: snow,
                author: snow,
                posted: z.number().int().positive(),
                content: z.string().max(5000),
                attachments: z.array(attachment).max(10),
                replies: z.number().int().min(0),
            }),
        )
        .max(500),
});
type Snapshot = z.infer<typeof snapshot>;
export function validSignature(
    body: string,
    timestamp: string,
    mac: string,
    key: string,
    now = Date.now(),
) {
    if (
        key.length < 32 ||
        !/^\d{13}$/.test(timestamp) ||
        Math.abs(now - Number(timestamp)) > 300_000 ||
        !/^\w{64}$/.test(mac) ||
        !/^[a-f0-9]+$/.test(mac)
    )
        return false;
    const expected = createHmac("sha256", key)
        .update(timestamp + "." + body)
        .digest();
    return timingSafeEqual(expected, Buffer.from(mac, "hex"));
}
export function normalizedPosts(data: Snapshot) {
    if (data.deleted) return [];
    return data.posts
        .filter((p) => p.author === data.owner && p.message !== data.thread)
        .map(({ author: _author, ...p }) => ({
            ...p,
            thread: data.thread,
            day: dayOf(p.posted),
        }))
        .filter((p) => days.includes(p.day));
}
// Copy files on published posts to Blob, reusing copies this thread already has.
export async function mirrorSnapshot(data: Snapshot, store: Store = blobStore) {
    if (data.deleted) return { data, pending: Promise.resolve() };
    const keep = new Set(normalizedPosts(data).map((p) => p.message));
    const prior = await database()
        .select({ attachments: updates.attachments })
        .from(updates)
        .where(eq(updates.thread, data.thread));
    const copied = await mirror(
        data.thread,
        data.posts.filter((p) => keep.has(p.message)),
        savedFiles(prior),
        store,
    );
    return { data: { ...data, posts: copied.posts }, pending: copied.pending };
}
// A complete snapshot makes edits, unmarks, deletions and HTTP retries converge.
// `removed` receives Blob URLs that the committed snapshot no longer references.
export async function ingest(
    data: Snapshot,
    profile?: DirectoryProfile,
    removed?: (urls: string[]) => void,
) {
    return database().transaction(async (tx) => {
        const prior = await tx.query.projects.findFirst({
            where: eq(projects.thread, data.thread),
        });
        if (prior?.retired || (prior && prior.discordId !== data.owner)) return { state: "stale" };
        const existing =
            prior ??
            (await tx.query.projects.findFirst({
                where: and(eq(projects.season, SEASON), eq(projects.discordId, data.owner)),
            }));
        if (existing && existing.thread !== data.thread)
            return { state: "duplicate", thread: existing.thread };
        if (existing?.synced && existing.synced >= data.observed)
            return { state: "stale", handle: existing.handle };
        if (data.deleted) {
            // Preserve a tombstone, so retries cannot revive a thread or block a replacement.
            if (existing) {
                const before = await tx
                    .select({ attachments: updates.attachments })
                    .from(updates)
                    .where(eq(updates.thread, data.thread));
                removed?.(orphans(before, []));
                await tx.delete(updates).where(eq(updates.thread, data.thread));
                await tx.delete(covers).where(eq(covers.thread, data.thread));
                await tx
                    .update(projects)
                    .set({
                        retired: true,
                        season: "retired:" + data.thread,
                        synced: data.observed,
                        subject: null,
                        avatarHash: null,
                        mentions: null,
                        displayName: null,
                        previousHandle: null,
                        description: "",
                        url: null,
                        title: "Removed",
                        handle: "removed",
                        coverVersion: -1,
                    })
                    .where(eq(projects.thread, data.thread));
            } else {
                await tx.insert(projects).values({
                    season: "retired:" + data.thread,
                    retired: true,
                    synced: data.observed,
                    created: data.created,
                    discordId: data.owner,
                    thread: data.thread,
                    handle: "removed",
                    title: "Removed",
                });
            }
            return { state: "ok", handle: "removed", days: 0, updates: 0, accepted: [] };
        }
        const person = profile?.discordId === data.owner ? profile : undefined;
        const change = existing ? changedProfile(existing, person) : undefined;
        const handle =
            change?.handle ??
            existing?.handle ??
            person?.handle ??
            "builder-" + createHash("sha256").update(data.thread).digest("hex").slice(0, 12);
        if (!existing) {
            await tx.insert(projects).values({
                season: SEASON,
                handle,
                displayName: person?.displayName,
                thread: data.thread,
                discordId: data.owner,
                title: data.title,
                created: data.created,
            });
        }
        await tx
            .update(projects)
            .set({
                synced: data.observed,
                avatarHash: data.avatarHash,
                mentions: data.mentions,
                ...change,
                ...(!existing?.edited ? { title: data.title } : {}),
            })
            .where(eq(projects.thread, data.thread));
        const posts = normalizedPosts(data);
        const before = await tx
            .select({ attachments: updates.attachments })
            .from(updates)
            .where(eq(updates.thread, data.thread));
        removed?.(orphans(before, posts));
        await tx.delete(updates).where(eq(updates.thread, data.thread));
        for (let i = 0; i < posts.length; i += 50)
            await tx.insert(updates).values(posts.slice(i, i + 50));
        return {
            state: "ok",
            handle,
            days: new Set(posts.map((p) => p.day)).size,
            updates: posts.length,
            accepted: posts.map((p) => p.message),
        };
    });
}
