import type { APIRoute } from "astro";
import { and, eq } from "drizzle-orm";
import { profileSummary } from "../../../lib/agent";
import { discordAvatarUrl, pixelAvatar } from "../../../lib/avatar";
import { database } from "../../../lib/db";
import { SEASON } from "../../../lib/dates";
import { cardAvatar, renderCard } from "../../../lib/og";
import { fontFile } from "../../../lib/og-font";
import { listings } from "../../../lib/public";
import { projects } from "../../../lib/schema";

async function avatar(handle: string, hash: string | null) {
    const project = await database().query.projects.findFirst({
        columns: { discordId: true },
        where: and(eq(projects.season, SEASON), eq(projects.handle, handle)),
    });
    if (!project) return undefined;
    try {
        const response = await fetch(discordAvatarUrl(project.discordId, hash), {
            redirect: "error",
            signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) return undefined;
        return await cardAvatar(await pixelAvatar(await response.arrayBuffer()));
    } catch {
        // A preview without the avatar is better than no preview.
        return undefined;
    }
}

export const GET: APIRoute = async ({ params }) => {
    const handle = (params.handle ?? "").toLowerCase();
    const [item] = handle ? await listings(handle) : [];
    if (!item) return new Response(null, { status: 404 });
    const [font, picture] = await Promise.all([fontFile(), avatar(item.handle, item.avatarHash)]);
    const png = renderCard(profileSummary(item), font, picture);
    return new Response(png, {
        headers: {
            "Content-Type": "image/png",
            "Cache-Control": "public, max-age=300, s-maxage=900, stale-while-revalidate=86400",
        },
    });
};
