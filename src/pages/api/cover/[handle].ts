import type { APIRoute } from "astro";
import { and, eq } from "drizzle-orm";
import { database } from "../../../lib/db";
import { covers, projects } from "../../../lib/schema";
import { SEASON } from "../../../lib/dates";
export const GET: APIRoute = async ({ params }) => {
    const [cover] = await database()
        .select({ image: covers.image })
        .from(covers)
        .innerJoin(projects, eq(covers.thread, projects.thread))
        .where(
            and(
                eq(projects.handle, params.handle!),
                eq(projects.season, SEASON),
                eq(projects.retired, false),
            ),
        );
    if (!cover) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(cover.image), {
        headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=300" },
    });
};
