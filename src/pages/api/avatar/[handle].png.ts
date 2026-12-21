import type { APIRoute } from "astro";
import { and, eq } from "drizzle-orm";
import { discordAvatarUrl, pixelAvatar } from "../../../lib/avatar";
import { database } from "../../../lib/db";
import { SEASON } from "../../../lib/dates";
import { projects } from "../../../lib/schema";

export const GET: APIRoute = async ({ params, request }) => {
    const project = await database().query.projects.findFirst({
        columns: { discordId: true, avatarHash: true },
        where: and(
            eq(projects.season, SEASON),
            eq(projects.handle, params.handle!),
            eq(projects.retired, false),
        ),
    });
    if (!project) return new Response(null, { status: 404 });
    const source = discordAvatarUrl(project.discordId, project.avatarHash);
    const tag = `"${project.avatarHash ?? source.split("/").at(-1)}"`;
    const headers = {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
        ETag: tag,
    };
    if (request.headers.get("if-none-match") === tag)
        return new Response(null, { status: 304, headers });
    try {
        const response = await fetch(source, {
            redirect: "error",
            signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) return new Response(null, { status: 502 });
        return new Response(await pixelAvatar(await response.arrayBuffer()), { headers });
    } catch {
        return new Response(null, { status: 502 });
    }
};
