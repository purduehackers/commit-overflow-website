import { del, head, put } from "@vercel/blob";
import type { Attachment } from "./schema";

// Discord signs attachment URLs and expires them within a day. Copy each published file to Blob once.
const DISCORD =
    /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\/(\d{15,22})\/(\d{15,22})\/([^/?#]+)/;
export const stored = (url: string) =>
    /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/attachments\//.test(url);
export const fromDiscord = (url: string) =>
    /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\//.test(url);
export const MAX_FILE = 100 * 1024 * 1024;
// The bot waits 12 seconds. Unfinished copies keep the Discord URL until a later sync.
const BUDGET = 7_000;

export type Store = {
    exists: (pathname: string) => Promise<string | undefined>;
    upload: (pathname: string, body: ReadableStream<Uint8Array>, type: string) => Promise<string>;
    remove: (urls: string[]) => Promise<void>;
    download: (url: string) => Promise<Response>;
};
export const blobStore: Store = {
    exists: (pathname) =>
        head(pathname).then(
            (found) => found.url,
            () => undefined,
        ),
    upload: async (pathname, body, contentType) =>
        (
            await put(pathname, body, {
                access: "public",
                contentType,
                addRandomSuffix: false,
                allowOverwrite: true,
                cacheControlMaxAge: 31_536_000,
            })
        ).url,
    remove: (urls) => del(urls),
    download: (url) => fetch(url, { redirect: "error", signal: AbortSignal.timeout(60_000) }),
};

export function blobPath(thread: string, message: string, url: string) {
    const match = DISCORD.exec(url);
    if (!match) return undefined;
    let name = match[3];
    try {
        name = decodeURIComponent(name);
    } catch {}
    name = name.replace(/[^\w.-]+/g, "-").slice(-120) || "file";
    return { id: match[2], pathname: `attachments/${thread}/${message}/${match[2]}/${name}` };
}

async function copy(store: Store, url: string, pathname: string) {
    const found = await store.exists(pathname);
    if (found) return found;
    const res = await store.download(url);
    if (!res.ok || !res.body) throw new Error(`Discord returned ${res.status}`);
    if (Number(res.headers.get("content-length")) > MAX_FILE) {
        await res.body.cancel();
        throw new Error("Attachment too large");
    }
    let size = 0;
    const limited = res.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
                size += chunk.length;
                if (size > MAX_FILE) controller.error(new Error("Attachment too large"));
                else controller.enqueue(chunk);
            },
        }),
    );
    const type = res.headers.get("content-type") || "application/octet-stream";
    return store.upload(pathname, limited, type);
}

type Mirrorable = { message: string; attachments: Attachment[] };
/**
 * Replace Discord attachment URLs with Blob URLs.
 * `known` maps Discord attachment IDs to Blob URLs already saved for this thread.
 * Returns copies still running at the deadline, so the caller can keep them alive.
 */
export async function mirror<T extends Mirrorable>(
    thread: string,
    posts: T[],
    known: Map<string, string>,
    store: Store = blobStore,
    budget = BUDGET,
) {
    const pending: Promise<unknown>[] = [];
    let release = () => {};
    const deadline = new Promise<undefined>((resolve) => {
        release = () => resolve(undefined);
    });
    const timer = setTimeout(release, budget);
    const result = await Promise.all(
        posts.map(async (post) => ({
            ...post,
            attachments: await Promise.all(
                post.attachments.map(async (file): Promise<Attachment> => {
                    const path = blobPath(thread, post.message, file.url);
                    if (!path) return file;
                    const saved = known.get(path.id);
                    if (saved) return { ...file, url: saved, source: path.id };
                    const job = copy(store, file.url, path.pathname);
                    pending.push(job.catch(() => undefined));
                    const url = await Promise.race([job, deadline]).catch((cause: unknown) => {
                        console.warn("Could not copy a Discord attachment", path.id, cause);
                        return undefined;
                    });
                    return url ? { ...file, url, source: path.id } : file;
                }),
            ),
        })),
    );
    clearTimeout(timer);
    return { posts: result, pending: Promise.allSettled(pending) };
}

export function savedFiles(posts: { attachments: Attachment[] }[]) {
    const map = new Map<string, string>();
    for (const post of posts)
        for (const file of post.attachments)
            if (file.source && stored(file.url)) map.set(file.source, file.url);
    return map;
}

export function orphans(
    before: { attachments: Attachment[] }[],
    after: { attachments: Attachment[] }[],
) {
    const kept = new Set(after.flatMap((p) => p.attachments.map((f) => f.url)));
    return [
        ...new Set(
            before
                .flatMap((p) => p.attachments.map((f) => f.url))
                .filter((u) => stored(u) && !kept.has(u)),
        ),
    ];
}
