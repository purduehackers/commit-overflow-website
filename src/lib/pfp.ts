import { createHmac } from "node:crypto";
import { z } from "zod";
import { discordAvatarUrl } from "./avatar";
import { placeHat } from "./hat";
import { makePfp } from "./cover";
import { required } from "./db";
import { linkedDiscord } from "./directory";

const result = z.object({
    id: z.string().regex(/^\d{15,22}$/),
    avatar: z
        .string()
        .regex(/^(a_)?[0-9a-f]{32}$/)
        .nullable(),
});

// The lookup lives beside the bot. Its Vercel share link is scoped to this
// single deployment. Never forward browser cookies or the user's ID session.
async function lookupAvatar(id: string, username?: string) {
    const url = new URL(required("PFP_LOOKUP_URL"));
    const signal = AbortSignal.timeout(8000);
    const headers = new Headers();
    if (url.searchParams.has("_vercel_share")) {
        const access = await fetch(url, { redirect: "manual", signal, cache: "no-store" });
        const jwt = access.headers.getSetCookie().find((v) => v.startsWith("_vercel_jwt="));
        if (!jwt) throw new Error("Avatar lookup unavailable");
        headers.set("cookie", jwt.split(";")[0]);
        url.searchParams.delete("_vercel_share");
    }
    const time = String(Date.now());
    const message = username ? `member.${id}.${time}.${username}` : `avatar.${id}.${time}`;
    if (username) headers.set("x-discord-username", username);
    headers.set("x-discord-id", id);
    headers.set("x-commit-time", time);
    headers.set(
        "x-commit-signature",
        createHmac("sha256", required("PFP_LOOKUP_SECRET")).update(message).digest("hex"),
    );
    const response = await fetch(url, {
        method: "POST",
        headers,
        signal,
        redirect: "error",
        cache: "no-store",
    });
    if (username && response.status === 404) return "not-found" as const;
    if (username && response.status === 403) return "not-member" as const;
    if (!response.ok) throw new Error("Discord lookup unavailable");
    const target = result.parse(await response.json());
    if (!username && target.id !== id) throw new Error("Unexpected Discord user");
    return target;
}

export async function generatePfp(userId: string, username?: string) {
    const id = await linkedDiscord(userId);
    if (!id) return "unconnected" as const;
    const target = await lookupAvatar(id, username);
    if (typeof target === "string") return target;
    const response = await fetch(discordAvatarUrl(target.id, target.avatar, 512), {
        redirect: "error",
        signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error("Discord avatar unavailable");
    const bytes = Buffer.from(await response.arrayBuffer());
    const png = await makePfp(bytes);
    const hat = await placeHat(bytes);
    return { png, hat };
}
