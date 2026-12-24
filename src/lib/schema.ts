import { sqliteTable, text, integer, blob, uniqueIndex, index } from "drizzle-orm/sqlite-core";

import type { Mentions } from "./discord";

const id = () => text("id").primaryKey();
const date = (name: string) => integer(name, { mode: "timestamp_ms" });
const timestamps = () => ({
    createdAt: date("created_at").notNull(),
    updatedAt: date("updated_at").notNull(),
});
export const user = sqliteTable("user", {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: integer("email_verified", { mode: "boolean" }).notNull(),
    image: text("image"),
    ...timestamps(),
});
const byUser = () =>
    text("user_id")
        .notNull()
        .references(() => user.id, { onDelete: "cascade" });
export const session = sqliteTable(
    "session",
    {
        id: id(),
        token: text("token").notNull().unique(),
        userId: byUser(),
        expiresAt: date("expires_at").notNull(),
        ipAddress: text("ip_address"),
        userAgent: text("user_agent"),
        ...timestamps(),
    },
    (t) => [index("session_user").on(t.userId)],
);
export const account = sqliteTable(
    "account",
    {
        id: id(),
        accountId: text("account_id").notNull(),
        providerId: text("provider_id").notNull(),
        userId: byUser(),
        accessToken: text("access_token"),
        refreshToken: text("refresh_token"),
        idToken: text("id_token"),
        accessTokenExpiresAt: date("access_token_expires_at"),
        refreshTokenExpiresAt: date("refresh_token_expires_at"),
        scope: text("scope"),
        password: text("password"),
        ...timestamps(),
    },
    (t) => [
        uniqueIndex("provider_subject").on(t.providerId, t.accountId),
        index("account_user").on(t.userId),
    ],
);
export const verification = sqliteTable(
    "verification",
    {
        id: id(),
        identifier: text("identifier").notNull(),
        value: text("value").notNull(),
        expiresAt: date("expires_at").notNull(),
        ...timestamps(),
    },
    (t) => [index("verification_identifier").on(t.identifier)],
);

// IDs from Discord must stay strings. A Discord thread is the durable project key.
export const projects = sqliteTable(
    "project",
    {
        thread: id(),
        season: text("season").notNull(),
        discordId: text("discord_id").notNull(),
        avatarHash: text("avatar_hash"),
        handle: text("handle").notNull(),
        previousHandle: text("previous_handle"),
        displayName: text("display_name"),
        mentions: text("mentions", { mode: "json" }).$type<Mentions>(),
        title: text("title").notNull(),
        description: text("description").notNull().default(""),
        url: text("url"),
        subject: text("subject"),
        created: integer("created").notNull(),
        edited: integer("edited"),
        synced: integer("synced"),
        retired: integer("retired", { mode: "boolean" }).notNull().default(false),
        coverVersion: integer("cover_version").notNull().default(0),
    },
    (t) => [
        uniqueIndex("season_owner").on(t.season, t.discordId),
        uniqueIndex("season_handle").on(t.season, t.handle),
        uniqueIndex("season_id_subject").on(t.season, t.subject),
    ],
);
const byProject = () =>
    text("thread")
        .notNull()
        .references(() => projects.thread, { onDelete: "cascade" });
export const covers = sqliteTable("cover", {
    thread: byProject().primaryKey(),
    image: blob("image", { mode: "buffer" }).notNull(),
});
// `source` is the Discord attachment ID once `url` points at the Blob copy.
export type Attachment = {
    url: string;
    alt: string;
    type: "image" | "video" | "file";
    source?: string;
};
export const updates = sqliteTable(
    "post",
    {
        message: id(),
        thread: byProject(),
        day: text("day").notNull(),
        posted: integer("posted").notNull(),
        content: text("content").notNull(),
        attachments: text("attachments", { mode: "json" }).$type<Attachment[]>().notNull(),
        replies: integer("replies").notNull().default(0),
    },
    (t) => [index("post_day").on(t.day, t.posted), index("post_thread").on(t.thread, t.posted)],
);
export type Project = typeof projects.$inferSelect;
export type Post = typeof updates.$inferSelect;
