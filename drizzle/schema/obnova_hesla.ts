/**
 * One-time codes for a forgotten password, at most one per member.
 * Only the bcrypt hash of the code is stored.
 * Migration: drizzle/migrations/0033_obnova_hesla.sql
 */
import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

export const obnovaHesla = pgTable("obnova_hesla", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  kodHash: text("kod_hash").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
