import { createHmac } from "node:crypto";
import { z } from "zod";
import { discordAvatarUrl } from "./avatar";
import { placeHat } from "./hat";
import { makePfp } from "./cover";
import { required } from "./db";
import { linkedDiscord } from "./directory";

const result = z.object({
    avatar: z
        .string()
        .regex(/^(a_)?[0-9a-f]{32}$/)
        .nullable(),
});

// The lookup lives beside the bot. Its Vercel share link is scoped to this
// single deployment. Never forward browser cookies or the user's ID session.
async function lookupAvatar(id: string) {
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
    headers.set("x-discord-id", id);
    headers.set("x-commit-time", time);
    headers.set(
        "x-commit-signature",
        createHmac("sha256", required("PFP_LOOKUP_SECRET"))
            .update(`avatar.${id}.${time}`)
            .digest("hex"),
    );
    const response = await fetch(url, {
        method: "POST",
        headers,
        signal,
        redirect: "error",
        cache: "no-store",
    });
    if (!response.ok) throw new Error("Discord lookup unavailable");
    return result.parse(await response.json()).avatar;
}

export async function generatePfp(userId: string) {
    const id = await linkedDiscord(userId);
    if (!id) return null;
    const hash = await lookupAvatar(id);
    const response = await fetch(discordAvatarUrl(id, hash, 512), {
        redirect: "error",
        signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error("Discord avatar unavailable");
    const bytes = Buffer.from(await response.arrayBuffer());
    const png = await makePfp(bytes);
    const hat = await placeHat(bytes);
    return { png, hat };
}
