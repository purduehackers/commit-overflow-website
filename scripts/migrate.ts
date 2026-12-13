import { migrate } from "drizzle-orm/libsql/migrator";
import { mkdirSync } from "node:fs";
import { database } from "../src/lib/db";
if (process.env.TURSO_DATABASE_URL?.startsWith("file:")) mkdirSync(".local", { recursive: true });
const db = database();
try {
    await migrate(db, { migrationsFolder: "./migrations" });
    console.log("Commit Overflow schema is current.");
} finally {
    db.$client.close();
}
