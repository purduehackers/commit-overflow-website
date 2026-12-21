import type { APIRoute } from "astro";
import { and, eq } from "drizzle-orm";
import { database } from "../../../lib/db";
import { defaultCover } from "../../../lib/editor";
import { covers, projects } from "../../../lib/schema";
import { SEASON } from "../../../lib/dates";

const png = (image: Uint8Array) =>
    new Response(new Uint8Array(image), {
        headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=300" },
    });

export const GET: APIRoute = async ({ params }) => {
    const project = await database().query.projects.findFirst({
        columns: { thread: true, coverVersion: true },
        where: and(
            eq(projects.handle, params.handle!),
            eq(projects.season, SEASON),
            eq(projects.retired, false),
        ),
    });
    if (!project || project.coverVersion === -1) return new Response(null, { status: 404 });
    if (project.coverVersion > 0) {
        const [cover] = await database()
            .select({ image: covers.image })
            .from(covers)
            .where(eq(covers.thread, project.thread));
        if (!cover) return new Response(null, { status: 404 });
        return png(new Uint8Array(cover.image));
    }
    try {
        const image = await defaultCover(project.thread);
        if (!image) return new Response(null, { status: 404 });
        return png(new Uint8Array(image));
    } catch {
        return new Response(null, { status: 502 });
    }
};
