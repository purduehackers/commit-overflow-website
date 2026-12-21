import { defineConfig } from "astro/config";
import vercel from "@astrojs/vercel";

export default defineConfig({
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
