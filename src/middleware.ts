import { previewOnly } from "./lib/db";
import { defineMiddleware } from "astro:middleware";
import { auth } from "./lib/auth";
export const onRequest = defineMiddleware(async (ctx, next) => {
    const path = ctx.url.pathname;
    ctx.locals.user = null;
    if (previewOnly && (path.startsWith("/api/") || !["GET", "HEAD"].includes(ctx.request.method)))
        return new Response("Read-only preview", { status: 503 });
    if (
        !previewOnly &&
        !path.startsWith("/api/") &&
        ctx.request.headers.get("cookie")?.includes("better-auth.session_token")
    ) {
        const current = await auth().api.getSession({ headers: ctx.request.headers });
        ctx.locals.user = current?.user ?? null;
    }
    const res = await next();
    if (!path.startsWith("/api/") || path.startsWith("/api/auth/"))
        res.headers.set("Cache-Control", "private, no-store");
    return res;
});
