import type { APIRoute } from "astro";
import { waitUntil } from "@vercel/functions";
import {
    snapshot,
    ingest,
    validSignature,
    viewRequest,
    publicProgress,
    mirrorSnapshot,
} from "../../lib/discord";
import { profileForDiscord } from "../../lib/identity";
import { blobStore } from "../../lib/media";
import { agentCommunity, agentProfile, communityRequest, profileRequest } from "../../lib/agent";
export const POST: APIRoute = async ({ request }) => {
    const key = process.env.COMMIT_OVERFLOW_SECRET;
    const reader = process.env.COMMIT_OVERFLOW_READER_SECRET;
    if (!key || reader === key) return new Response(null, { status: 503 });
    const length = Number(request.headers.get("content-length"));
    if (length > 2_000_000) return new Response(null, { status: 413 });
    const body = await request.text();
    if (body.length > 2_000_000) return new Response(null, { status: 413 });
    const time = request.headers.get("x-commit-time") ?? "";
    const signature = request.headers.get("x-commit-signature") ?? "";
    const gateway = validSignature(body, time, signature, key);
    if (!gateway && !validSignature(body, time, signature, reader ?? ""))
        return new Response(null, { status: 401 });
    const payload: unknown = await new Response(body).json().catch(() => null);
    const profile = profileRequest.safeParse(payload);
    if (profile.success)
        return Response.json(await agentProfile(profile.data.owner), {
            headers: { "Cache-Control": "no-store" },
        });
    if (communityRequest.safeParse(payload).success)
        return Response.json(await agentCommunity(), {
            headers: { "Cache-Control": "no-store" },
        });
    // Only the gateway may query the Discord view or change the snapshot.
    if (!gateway) return new Response(null, { status: 403 });
    const view = viewRequest.safeParse(payload);
    if (view.success)
        return Response.json(await publicProgress(view.data.owner), {
            headers: { "Cache-Control": "no-store" },
        });
    const parsed = snapshot.safeParse(payload);
    if (!parsed.success || parsed.data.observed > Date.now() + 300000)
        return new Response(null, { status: 400 });
    // Keep existing identities and accept progress during a Directory outage.
    const [person, { data, pending }] = await Promise.all([
        parsed.data.deleted
            ? undefined
            : profileForDiscord(parsed.data.owner).catch(() => undefined),
        mirrorSnapshot(parsed.data),
    ]);
    const removed: string[] = [];
    const result = await ingest(data, person, (urls) => removed.push(...urls));
    const cleanup =
        result.state === "ok" && removed.length
            ? blobStore.remove(removed).catch((cause: unknown) => {
                  console.warn("Could not delete removed attachments", cause);
              })
            : undefined;
    // Let slow copies finish, so the next sync can reuse them.
    waitUntil(Promise.all([pending, cleanup]));
    return Response.json(result);
};
