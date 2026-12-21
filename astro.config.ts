import { defineConfig } from "astro/config";
import vercel from "@astrojs/vercel";
import { teaserRoutes } from "./teaser/routes";

// A production deploy from a feature checkout should still serve the countdown.
// The launch merge onto main will bring these community routes with it.
const teaser =
    process.env.COMMIT_OVERFLOW_TEASER === "1" ||
    (process.env.VERCEL_ENV === "production" && process.env.VERCEL_GIT_COMMIT_REF !== "main");

export default defineConfig({
    srcDir: teaser ? "./teaser" : "./src",
    integrations: teaser ? [teaserRoutes] : [],
    site: "https://commit.purduehackers.com",
    output: "server",
    adapter: vercel(),
    trailingSlash: "never",
    security: { checkOrigin: true },
    devToolbar: { enabled: false },
    vite: {
        server: {
            fs: {
                deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.local/**", "**/*.db*"],
            },
        },
        ssr: { external: ["sharp", "@libsql/client", "@resvg/resvg-js"] },
    },
});
