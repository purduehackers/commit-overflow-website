// Standalone in Wack Hacker's Vercel project. Keep its bot token out of the website.
const { createHmac, timingSafeEqual } = require("node:crypto");

const members = "/guilds/772576325897945119/members";
const snowflake = /^\d{15,22}$/;

function discord(path, signal) {
    return fetch(`https://discord.com/api/v10${path}`, {
        headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` },
        signal,
        redirect: "error",
    });
}

module.exports = async (request, response) => {
    response.setHeader("Cache-Control", "private, no-store");
    const stop = (status) => response.writeHead(status).end();
    if (request.method !== "POST") return stop(405);
    const id = request.headers["x-discord-id"];
    const username = request.headers["x-discord-username"];
    const time = request.headers["x-commit-time"];
    const signature = request.headers["x-commit-signature"];
    if (
        !snowflake.test(id) ||
        (username !== undefined && !/^[a-z0-9._]{2,32}$/.test(username)) ||
        !/^\d{13}$/.test(time) ||
        Math.abs(Date.now() - Number(time)) > 60_000 ||
        !/^[a-f0-9]{64}$/.test(signature)
    )
        return stop(401);

    const message = username ? `member.${id}.${time}.${username}` : `avatar.${id}.${time}`;
    const keys = [process.env.PFP_PRODUCTION_KEY, process.env.PFP_PREVIEW_KEY];
    const valid = keys.some((key) => {
        if (!key || key.length < 32) return false;
        const digest = createHmac("sha256", key).update(message).digest();
        return timingSafeEqual(digest, Buffer.from(signature, "hex"));
    });
    if (!valid) return stop(401);

    try {
        const signal = AbortSignal.timeout(6500);
        let user;
        if (username) {
            // Check the signed-in viewer before looking up anyone else.
            const viewer = await discord(`${members}/${id}`, signal);
            if (viewer.status === 404) return stop(403);
            if (!viewer.ok) return stop(viewer.status === 429 ? 429 : 502);
            const member = await viewer.json();
            if (member.pending || member.user?.id !== id) return stop(403);

            // Discord searches username AND nickname prefixes. Never take the first hit.
            const query = new URLSearchParams({ query: username, limit: "1000" });
            const result = await discord(`${members}/search?${query}`, signal);
            if (!result.ok) return stop(result.status === 429 ? 429 : 502);
            const matches = (await result.json()).filter(
                (m) => !m.pending && m.user?.username?.toLowerCase() === username,
            );
            if (matches.length !== 1) return stop(404);
            user = matches[0].user;
        } else {
            const result = await discord(`/users/${id}`, signal);
            if (!result.ok) return stop(result.status === 429 ? 429 : 502);
            user = await result.json();
            if (user.id !== id) return stop(502);
        }
        if (!snowflake.test(user.id) || user.avatar === undefined) return stop(502);
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ id: user.id, avatar: user.avatar }));
    } catch {
        return stop(502);
    }
};
