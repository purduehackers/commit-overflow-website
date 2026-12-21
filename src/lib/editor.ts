import { and, desc, eq, or, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Match } from "./identity";
import { database } from "./db";
import { projects, covers, updates, type Post } from "./schema";
import { makeCover, MAX_BYTES } from "./cover";
import { fromDiscord, stored } from "./media";

const projectFields = z.object({
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().max(1200),
    url: z.union([
        z.literal(""),
        z
            .url()
            .max(500)
            .refine((value) => /^https?:\/\//i.test(value)),
    ]),
});

export function threadImages(posts: Post[]) {
    return posts.flatMap((post) =>
        post.attachments
            .map((file, i) => ({ ...file, key: post.message + "-" + i }))
            .filter((file) => file.type === "image"),
    );
}

export async function readImage(url: string, maxBytes = MAX_BYTES) {
    if (!(stored(url) || fromDiscord(url))) throw new Error("Unknown image");
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8000) });
    if (!res.ok || !res.body || Number(res.headers.get("content-length")) > maxBytes)
        throw new Error("Image unavailable");
    let size = 0;
    const chunks: Uint8Array[] = [];
    for await (const chunk of res.body) {
        size += chunk.length;
        if (size > maxBytes) throw new Error("Image too large");
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

// A form can reference an attachment on this project, never supply a fetch URL.
async function fromThread(thread: string, key: string) {
    const posts = await database().select().from(updates).where(eq(updates.thread, thread));
    const file = threadImages(posts).find((f) => f.key === key);
    if (!file) throw new Error("Unknown image");
    return readImage(file.url);
}

export async function defaultCover(thread: string) {
    const posts = await database()
        .select()
        .from(updates)
        .where(eq(updates.thread, thread))
        .orderBy(desc(updates.posted), desc(updates.message));
    const file = threadImages(posts)[0];
    if (!file) return undefined;
    // Discord photos can exceed the 4 MB upload cap. Dithering still shrinks them to 520×274.
    return makeCover(await readImage(file.url, 12_000_000), 12_000_000);
}

export async function saveProject(match: Extract<Match, { state: "linked" }>, form: FormData) {
    const { project, subject } = match;
    const { thread } = project;
    if (form.get("thread") !== thread) return "Your thread changed. Reload the editor.";
    const parsed = projectFields.safeParse(Object.fromEntries(form));
    if (!parsed.success)
        return "Enter a title, a description up to 1,200 characters and an optional http or https link.";
    const { title, description, url } = parsed.data;
    const choice = form.get("choice") ?? "keep";
    if (typeof choice !== "string") return "Select a cover image.";
    let image: Buffer | undefined;
    if (choice !== "remove" && choice !== "keep") {
        try {
            const file = form.get("cover");
            if (choice === "upload") {
                if (!file || typeof file === "string" || file.size > MAX_BYTES)
                    throw new Error("Missing or oversized file");
                image = await makeCover(Buffer.from(await file.arrayBuffer()));
            } else image = await makeCover(await fromThread(thread, choice));
        } catch {
            return "Choose a PNG, JPEG or WebP up to 4 MB and 24 megapixels. If a thread photo expired, upload it here.";
        }
    }
    await database().transaction(async (tx) => {
        const changed = await tx
            .update(projects)
            .set({
                title,
                description,
                url: url || null,
                subject,
                edited: Date.now(),
                coverVersion: image ? Date.now() : choice === "remove" ? -1 : undefined,
            })
            .where(
                and(
                    eq(projects.thread, thread),
                    eq(projects.retired, false),
                    eq(projects.discordId, project.discordId),
                    or(isNull(projects.subject), eq(projects.subject, subject)),
                ),
            )
            .returning({ id: projects.thread });
        if (!changed.length) throw new Error("Project unavailable");
        if (image)
            await tx
                .insert(covers)
                .values({ thread, image })
                .onConflictDoUpdate({ target: covers.thread, set: { image } });
        else if (choice === "remove") await tx.delete(covers).where(eq(covers.thread, thread));
    });
    return null;
}
