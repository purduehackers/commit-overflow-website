import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { database } from "./db";
import { BADGE, END, GOAL, SEASON, START, days, today } from "./dates";
import { discordUrl } from "./discord";
import { coverUrl, listings, projectHref, type Listing } from "./public";
import { projects } from "./schema";

// Wack Hacker's Commit Overflow agent reads public progress through the signed Discord endpoint.
export const SITE = "https://commit.purduehackers.com";
const snow = z.string().regex(/^\d{15,22}$/);
export const profileRequest = z.object({ action: z.literal("profile"), owner: snow }).strict();
export const communityRequest = z.object({ action: z.literal("community") }).strict();

const absolute = (path: string | undefined) =>
    path ? (path.startsWith("/") ? SITE + path : path) : null;
const excerpt = (text: string, max = 280) =>
    text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;

export function profileSummary(item: Listing, now = today()) {
    return {
        season: SEASON,
        handle: item.handle,
        displayName: item.displayName,
        title: item.title,
        description: item.description,
        url: item.url,
        thread: item.thread,
        page: SITE + projectHref(item.handle),
        threadUrl: discordUrl(item.thread),
        avatar: SITE + "/api/avatar/" + encodeURIComponent(item.handle) + ".png",
        cover: absolute(coverUrl(item)),
        // Uploaded covers are dithered on the site. A first image is the raw attachment.
        coverDithered: item.coverVersion > 0,
        created: item.created,
        start: START,
        end: END,
        today: now,
        activity: days.map((day, i) => ({ day, updates: item.counts[i] })),
        stats: item.stats,
        updates: item.posts.length,
        goal: BADGE,
        recent: item.posts.slice(0, 5).map((p) => ({
            message: p.message,
            day: p.day,
            posted: p.posted,
            content: excerpt(p.content),
            link: discordUrl(item.thread, p.message),
            attachments: p.attachments.length,
            image: p.attachments.find((a) => a.type === "image")?.url ?? null,
        })),
    };
}

export function communitySummary(all: Listing[], now = today()) {
    const builders = days.map((_, i) => all.filter((p) => p.counts[i] > 0).length);
    const totals = days.map((_, i) => all.reduce((sum, p) => sum + p.counts[i], 0));
    return {
        season: SEASON,
        start: START,
        end: END,
        today: now,
        goal: GOAL,
        badge: BADGE,
        projects: all.length,
        builderDays: builders.reduce((a, b) => a + b, 0),
        updates: totals.reduce((a, b) => a + b, 0),
        badges: all.filter((p) => p.stats.total >= BADGE).length,
        activity: days.map((day, i) => ({ day, builders: builders[i], updates: totals[i] })),
        page: SITE,
    };
}

export async function agentProfile(owner: string) {
    const found = await database().query.projects.findFirst({
        columns: { handle: true },
        where: and(
            eq(projects.season, SEASON),
            eq(projects.discordId, owner),
            eq(projects.retired, false),
        ),
    });
    if (!found) return null;
    const [item] = await listings(found.handle);
    return item ? profileSummary(item) : null;
}

export const agentCommunity = async () => communitySummary(await listings());
