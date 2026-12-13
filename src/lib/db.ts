import type * as LocalClient from "@libsql/client";
import { createRequire } from "node:module";
import { createClient } from "@libsql/client/http";
import { drizzle } from "drizzle-orm/libsql/http";
import * as schema from "./schema";

export function required(name: string) {
    const value = process.env[name]?.trim();
    if (!value) throw new Error(`Set ${name} on the server`);
    return value;
}
function connect() {
    const url = required("TURSO_DATABASE_URL");
    if (process.env.VERCEL && url.startsWith("file:"))
        throw new Error("Set a remote Turso database on Vercel");
    // File-backed development needs the native binding. Vercel uses Turso over HTTPS.
    const client = url.startsWith("file:")
        ? (createRequire(import.meta.url)("@libsql/client") as typeof LocalClient).createClient({
              url,
          })
        : createClient({ url, authToken: required("TURSO_AUTH_TOKEN") });
    return drizzle(client, { schema });
}
let connection: ReturnType<typeof connect> | undefined;
export const database = () => (connection ??= connect());
export type Database = ReturnType<typeof database>;

export const previewOnly = process.env.VERCEL_ENV === "preview" && !process.env.TURSO_DATABASE_URL;
export const sampleData = previewOnly || process.env.TURSO_DATABASE_URL === "file:./.local/demo.db";
