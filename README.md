# Commit Overflow

The winter project site for Purdue Hackers. One Discord forum thread becomes one public project. Members mark updates with 🟩, and [Wack Hacker](https://github.com/purduehackers/wack-hacker) sends them to this Astro server. A builder can claim the page through Purdue Hackers ID and edit its title, description, link and cover.

## Try it locally

Use Node 24 and Bun. New databases start empty. Configure ID and your signing key in the ignored local file before signing in or accepting updates.

```sh
bun install --frozen-lockfile
cp .env.example .env.local
bun run db:migrate
bun dev
```

Open [the community graph](http://localhost:4321), [your project](http://localhost:4321/me), [the feed](http://localhost:4321/feed) or [the gallery](http://localhost:4321/projects).

```sh
bun run lint
bun run test
bun run build
```

Tests use temporary databases, a local OpenID provider and fixtures. They make no posts to Discord. Run `bun run db:generate` after a schema change, review the SQL, then apply it with `bun run db:migrate`.

## How data moves

- The bot watches [the 2026 forum](https://discord.com/channels/772576325897945119/1581759908079214844). It grants the season role and pins a welcome message. Only marked updates by the thread owner enter the feed. Each snapshot includes attachments and reply counts. The starter supplies the project name and the owner’s Discord avatar hash. The site fetches the 16 px avatar from Discord and uses the same 4×4 nearest-neighbor PNG and pixelated display as the 2025 feed. Avatar changes refresh the image URL on sync.
- The bot signs the raw UTF-8 request body for `POST /api/discord` using HMAC-SHA256 over `timestamp.body`. The timestamp in `x-commit-time` is in milliseconds, and `x-commit-signature` is lowercase hex. The server accepts five minutes of clock skew. The same endpoint accepts a signed `{"action":"view","owner":"…"}` for the Discord progress command.
- The database keys a project by thread ID and an update by Discord message ID. A newer snapshot replaces only that project's updates in one transaction. Unmarking or deleting an update removes it. Deleting the thread retires the project and frees its owner's slot. The bot refreshes signed Discord media links every three hours. Feed media stays in color. Covers are resized to 520×274, contrast-normalised and Atkinson-dithered to the same four-color PNG as the PFP generator. Until a builder selects a cover, `/api/cover/[handle]` dithers the most recent thread image.
- The homepage counts distinct builders per day. Selecting a date ranks the active project IDs by a hash of the date and thread ID, then shows the first three. Each card opens that project's feed for the date. Date links preserve the feed filters and skip empty days.
- Better Auth uses the verified ID subject to look up the connected Discord account in ID Directory. The signed Discord sync looks up the owner’s name and preferred username in ID Directory. If the builder has no linked ID yet, a neutral project address works until they link Discord in ID. The previous address redirects to the new one. The first login lookup scans paginated results and discards other rows. Claimed projects use the Discord ID filter. The editor rechecks the connection on every save. Missing connections are resolved in ID settings. No local Discord OAuth client is required.
- The season parameters are in [dates.ts](src/lib/dates.ts). Dec 21, 2026 through Jan 11, 2027 are inclusive. The day boundary is 6 am in Indianapolis. Anything posted before opening day ends at 6 am ET on Dec 22 counts for Dec 21. Ten distinct days earn the on-site badge. The community goal is 1,000 builder-days.

## Configure ID and Vercel

1. Connect an empty Turso database through the Purdue Hackers Vercel Marketplace to the `commit-overflow-website` project. Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` for that environment. Run `bun run db:migrate` from a trusted shell with those values explicitly exported and verify the target first. The build makes no schema changes. Use separate preview and production databases. Both environments require remote storage.
2. Set `BETTER_AUTH_URL` to the site origin, generate a unique `BETTER_AUTH_SECRET` and set `ID_CLIENT_ID` and `ID_CLIENT_SECRET`. The ID app needs authorization code with PKCE and `openid profile email`. Its server credentials need `directory:roles directory:discord` on the ID Directory resource. A separate directory client can use `ID_DIRECTORY_CLIENT_ID` and `ID_DIRECTORY_CLIENT_SECRET`.
3. Register both callbacks with ID. Add an exact callback for any authenticated staging origin as well.
   - `http://localhost:4321/api/auth/callback/purduehackers`
   - `https://commit.purduehackers.com/api/auth/callback/purduehackers`
4. Set `COMMIT_OVERFLOW_SECRET` on the site using a separate random value of at least 32 characters. After checking sign-in, thread matching and the production endpoint, configure the identical key on Wack Hacker's supervisor. This enables live Discord actions. Leave the key out of untrusted previews and the repository.
5. For a separate read-only agent, set a different random key of at least 32 characters as `COMMIT_OVERFLOW_READER_SECRET` on the site and `COMMIT_OVERFLOW_SECRET` on the agent. This key can only sign `profile` and `community` requests. Keep the original key on the Discord gateway. The endpoint refuses requests if both keys match.

The footer and old archive URL lead to the [2025 recap](https://blog.purduehackers.com/posts/commit-overflow-2025). The old D1, Discord login and receipt code remains in Git history. This season has no checkpoint, visibility, or wrap-up flow.

## PFP generator

The generator looks up the signed-in member's Discord connection each time, even before they have a project. It Atkinson-dithers a 128×128 still in the project cover palette and enlarges it to 512×512 with hard edges, so each dot is a 4×4 block. It serves the result inline with private, no-store headers. It never changes the Discord account or stores the result.

Use `/pfp-generator?username=snowpal` to make a PNG for another Purdue Hackers Discord member. The link survives ID sign-in. Use the exact Discord username with or without `@`. The viewer needs a linked Discord account in the server. The other member needs no ID account or project. Omit `username` to use your own picture.

The read-only Discord lookup in `integrations/discord-avatar` runs separately in the bot's Vercel project. In a clean directory linked to the bot project, run `sh build.sh` next to `index.cjs` and deploy the prebuilt output as an isolated preview with `PFP_PREVIEW_KEY` and `PFP_PRODUCTION_KEY` set to independent random secrets. Keep that deployment available. Set the website's sensitive `PFP_LOOKUP_URL` to the deployment-specific share URL for `/api/avatar` and `PFP_LOOKUP_SECRET` to the corresponding signing key. The lookup accepts signed POST requests for 60 seconds and returns only the selected Discord user ID and avatar hash to the server. No Discord token or project-wide protection bypass is needed on the site.

### Discord post Markdown

Normal snapshots can include a top-level `mentions` object shared by all posts.
Its `users` and `channels` maps associate snowflake IDs with unprefixed names.
The `roles` map uses the same keys with values like `{"name":"Organizer","color":"#ffb000"}`.
Color is optional. Each accepted map set replaces the previous one. Send three
empty maps to clear it. Omitting `mentions` preserves existing lookups.

Run `bun run db:migrate` against the target database before deploying this version.
Migration 0003 adds nullable JSON storage. Existing rows need no backfill.
Unresolved mentions show fallback names until a new snapshot supplies them.

Feed and project pages render visible posts from raw Markdown on the server
with `@purduehackers/discord-markdown-utils` and sanitize the HTML with
`rehype-sanitize`. Timestamps use Indianapolis time. Custom emoji load from
Discord's CDN. Markdown images display alt text and attachments render separately.
The website needs no Discord credentials or API calls for rendering.

The `rehypeGitLinks` plugin formats bare Git URLs before sanitization.
