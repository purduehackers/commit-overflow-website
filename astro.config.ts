import { defineConfig } from "astro/config";
import vercel from "@astrojs/vercel";

// Build only the countdown, ID and PFP routes for the pre-launch site.
const teaser = process.env.COMMIT_OVERFLOW_TEASER === "1";

export default defineConfig({
    srcDir: teaser ? "./teaser" : "./src",
    integrations: teaser
        ? [
              {
                  name: "commit-overflow-teaser",
                  hooks: {
                      "astro:config:setup": ({ injectRoute }) => {
                          for (const [pattern, entrypoint] of [
                              ["/login", "./src/pages/login.astro"],
                              ["/feed/[...path]", "./teaser/legacy.ts"],
                              ["/receipt/[...path]", "./teaser/legacy.ts"],
                              ["/pfp-generator", "./src/pages/pfp-generator.astro"],
                              ["/api/auth/[...all]", "./src/pages/api/auth/[...all].ts"],
                          ])
                              injectRoute({ pattern, entrypoint });
                      },
                  },
              },
          ]
        : [],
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
