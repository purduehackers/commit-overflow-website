import { defineConfig } from "astro/config";
import vercel from "@astrojs/vercel";
import { teaserRoutes } from "./teaser/routes";

export default defineConfig({
    srcDir: "./teaser",
    integrations: [teaserRoutes],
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
        ssr: { external: ["sharp", "@libsql/client"] },
    },
});
