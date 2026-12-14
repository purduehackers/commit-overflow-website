// Standalone in Wack Hacker's Vercel project. Keep its bot token out of the website.
const { createHmac, timingSafeEqual } = require("node:crypto");

module.exports = async (request, response) => {
    response.setHeader("Cache-Control", "private, no-store");
    const stop = (status) => response.writeHead(status).end();
    if (request.method !== "POST") return stop(405);
    const id = request.headers["x-discord-id"];
    const time = request.headers["x-commit-time"];
    const signature = request.headers["x-commit-signature"];
    if (
        !/^\d{15,22}$/.test(id) ||
        !/^\d{13}$/.test(time) ||
        Math.abs(Date.now() - Number(time)) > 60_000 ||
        !/^[a-f0-9]{64}$/.test(signature)
    ) return stop(401);
    const keys = [process.env.PFP_PRODUCTION_KEY, process.env.PFP_PREVIEW_KEY];
    const valid = keys.some((key) => {
        if (!key || key.length < 32) return false;
        const digest = createHmac("sha256", key).update(`avatar.${id}.${time}`).digest();
        return timingSafeEqual(digest, Buffer.from(signature, "hex"));
    });
    if (!valid) return stop(401);

    try {
        const result = await fetch(`https://discord.com/api/v10/users/${id}`, {
            headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` },
            signal: AbortSignal.timeout(4500),
            redirect: "error",
        });
        if (!result.ok) return stop(result.status === 429 ? 429 : 502);
        const user = await result.json();
        if (user.id !== id || user.avatar === undefined) return stop(502);
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ avatar: user.avatar }));
    } catch {
        return stop(502);
    }
};
