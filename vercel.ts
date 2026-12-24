import { routes, type VercelConfig } from "@vercel/config/v1";

export const config: VercelConfig = {
    framework: "astro",
    cleanUrls: true,
    trailingSlash: false,

    buildCommand: "bun run build && bun run db:migrate",

    headers: [
        routes.cacheControl("/_astro/(.*)", {
            public: true,
            maxAge: "1year",
            immutable: true,
        }),
        routes.cacheControl("/favicon.png", {
            public: true,
            maxAge: "1day",
        }),
        routes.header("/(.*)", [
            { key: "X-Content-Type-Options", value: "nosniff" },
            { key: "X-Frame-Options", value: "DENY" },
        ]),
    ],
};
