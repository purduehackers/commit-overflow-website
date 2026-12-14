# Commit Overflow winter teaser

`main` serves the [countdown](https://commit.purduehackers.com/) and [PFP generator](https://commit.purduehackers.com/pfp-generator). The community graph, projects, feed, editor and Discord sync live on [the 2026 branch](https://github.com/purduehackers/commit-overflow-website/tree/codex/commit-overflow-2026) until launch.

## Development

Use Node 24 and Bun. The default Astro build on this branch serves the countdown in `teaser/pages` and only the server routes listed in `teaser/routes.ts`. No build flag is required.

```sh
bun install --frozen-lockfile
cp .env.example .env.local
bun run db:migrate
bun run dev
```

The countdown works without login. To test sign-in, configure the ID client and Better Auth in `.env.local`. Use a local or separate preview database. The auth schema and migration history are shared with the event site so existing sign-ins survive launch.

```sh
bun run lint
bun run test
bun run build
```

## ID and avatars

1. Set `BETTER_AUTH_URL` to the site origin, generate a unique `BETTER_AUTH_SECRET` and set `ID_CLIENT_ID` and `ID_CLIENT_SECRET`. The ID app needs authorization code with PKCE and `openid profile email`. Its server credentials need `directory:roles directory:discord` on the ID Directory resource. A separate directory client can use `ID_DIRECTORY_CLIENT_ID` and `ID_DIRECTORY_CLIENT_SECRET`.
2. Register both callbacks with ID. Add an exact callback for any authenticated staging origin as well.
   - `http://localhost:4321/api/auth/callback/purduehackers`
   - `https://commit.purduehackers.com/api/auth/callback/purduehackers`

The community site and teaser share `/login`, `/pfp-generator`, Better Auth and the same ID callback. The generator looks up the signed-in member's Discord connection each time, even before they have a project. It Atkinson-dithers a 128×128 still in the project cover palette and enlarges it to 512×512 with hard edges, so each dot is a 4×4 block. It serves the result inline with private, no-store headers. It never changes the Discord account or stores the result.

Use `/pfp-generator?username=snowpal` to make a PNG for another Purdue Hackers Discord member. The link survives ID sign-in. Use the exact Discord username with or without `@`. The viewer needs a linked Discord account in the server. The other member needs no ID account or project. Omit `username` to use your own picture.

The read-only Discord lookup in `integrations/discord-avatar` runs separately in the bot's Vercel project. In a clean directory linked to the bot project, run `sh build.sh` next to `index.cjs` and deploy the prebuilt output as an isolated preview with `PFP_PREVIEW_KEY` and `PFP_PRODUCTION_KEY` set to independent random secrets. Keep that deployment available. Set the website's sensitive `PFP_LOOKUP_URL` to the deployment-specific share URL for `/api/avatar` and `PFP_LOOKUP_SECRET` to the corresponding signing key. The lookup accepts signed POST requests for 60 seconds and returns only the selected Discord user ID and avatar hash to the server. No Discord token or project-wide protection bypass is needed on the site.
