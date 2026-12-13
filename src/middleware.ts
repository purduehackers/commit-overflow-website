import { defineMiddleware } from "astro:middleware";
import { auth } from "./lib/auth";
import { claimedProject } from "./lib/identity";
import { recap } from "./lib/dates";
export const onRequest = defineMiddleware(async (ctx, next) => {
    const path = ctx.url.pathname;
    if (path === "/2025") return ctx.redirect(recap, 301);
    ctx.locals.user = null;
    // Vercel also gives each build a unique host. Start OAuth on the registered
    // branch alias so the callback receives the state cookie set at sign-in.
    if (
        process.env.VERCEL_ENV === "preview" &&
        process.env.BETTER_AUTH_URL &&
        ctx.request.method === "GET" &&
        !path.startsWith("/api/")
    ) {
        const target = new URL(process.env.BETTER_AUTH_URL);
        if (ctx.url.origin !== target.origin) {
            target.pathname = path;
            target.search = ctx.url.search;
            return ctx.redirect(target.href, 307);
        }
    }
    if (
        !path.startsWith("/api/") &&
        ctx.request.headers.get("cookie")?.includes("better-auth.session_token")
    ) {
        const current = await auth().api.getSession({ headers: ctx.request.headers });
        ctx.locals.user = current?.user ?? null;
        if (ctx.locals.user) ctx.locals.project = await claimedProject(ctx.locals.user.id);
    }
    const res = await next();
    if (!path.startsWith("/api/") || path.startsWith("/api/auth/"))
        res.headers.set("Cache-Control", "private, no-store");
    return res;
});
