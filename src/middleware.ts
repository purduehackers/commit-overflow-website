import { defineMiddleware, sequence } from "astro:middleware";
import { session } from "./lib/session";
import { claimedProject } from "./lib/identity";
import { recap } from "./lib/dates";

export const onRequest = sequence(
    session,
    defineMiddleware(async (ctx, next) => {
        const path = ctx.url.pathname;
        if (path === "/2025") return ctx.redirect(recap, 301);
        if (ctx.locals.user && path !== "/pfp-generator" && path !== "/login")
            ctx.locals.project = await claimedProject(ctx.locals.user.id);
        return next();
    }),
);
