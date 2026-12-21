import type { APIRoute } from "astro";
import { snapshot, ingest, validSignature, viewRequest, publicProgress } from "../../lib/discord";
import { profileForDiscord } from "../../lib/identity";
export const POST: APIRoute = async ({ request }) => {
    const key = process.env.COMMIT_OVERFLOW_SECRET;
    if (!key) return new Response(null, { status: 503 });
    const length = Number(request.headers.get("content-length"));
    if (length > 2_000_000) return new Response(null, { status: 413 });
    const body = await request.text();
    if (body.length > 2_000_000) return new Response(null, { status: 413 });
    const h = request.headers;
    if (!validSignature(body, h.get("x-commit-time") ?? "", h.get("x-commit-signature") ?? "", key))
        return new Response(null, { status: 401 });
    const payload: unknown = await new Response(body).json().catch(() => null);
    const view = viewRequest.safeParse(payload);
    if (view.success)
        return Response.json(await publicProgress(view.data.owner), {
            headers: { "Cache-Control": "no-store" },
        });
    const parsed = snapshot.safeParse(payload);
    if (!parsed.success || parsed.data.observed > Date.now() + 300000)
        return new Response(null, { status: 400 });
    // Keep existing identities and accept progress during a Directory outage.
    const profile = parsed.data.deleted
        ? undefined
        : await profileForDiscord(parsed.data.owner).catch(() => undefined);
    return Response.json(await ingest(parsed.data, profile));
};
