import type { AstroIntegration } from "astro";

// Only these server routes are available alongside the static countdown.
export const teaserRoutes: AstroIntegration = {
    name: "commit-overflow-teaser",
    hooks: {
        "astro:config:setup": ({ injectRoute }) => {
            for (const [pattern, entrypoint] of [
                ["/login", "./src/pages/login.astro"],
                ["/feed/[...path]", "./teaser/legacy.ts"],
                ["/receipt/[...path]", "./teaser/legacy.ts"],
                ["/pfp-generator", "./src/pages/pfp-generator.astro"],
                ["/api/auth/[...all]", "./src/pages/api/auth/[...all].ts"],
                // Wack Hacker syncs threads and answers /commit-overflow before the pages launch.
                ["/api/discord", "./src/pages/api/discord.ts"],
            ]) {
                injectRoute({ pattern, entrypoint });
            }
        },
    },
};
