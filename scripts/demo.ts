import { database } from "../src/lib/db";
import { SEASON } from "../src/lib/dates";
import { projects, updates } from "../src/lib/schema";
import { demoData } from "../src/lib/demo";
if (process.env.VERCEL || process.env.TURSO_DATABASE_URL !== "file:./.local/demo.db")
    throw new Error("Use TURSO_DATABASE_URL=file:./.local/demo.db for the demo.");
const db = database();
try {
    await db.transaction(async (tx) => {
        for (const [i, { project, posts }] of demoData().entries()) {
            await tx
                .insert(projects)
                .values({ ...project, discordId: "80000000000000000" + i, season: SEASON })
                .onConflictDoNothing();
            await tx.insert(updates).values(posts).onConflictDoNothing();
        }
    });
    console.log("Local sample projects loaded.");
} finally {
    db.$client.close();
}
