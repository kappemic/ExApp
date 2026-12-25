/**
 * Waiting list of a full trip, ordered by the time of joining.
 * Migration: drizzle/migrations/0035_nahradnici.sql (foreign key to expeditions lives there).
 */
import { pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";

export const nahradnici = pgTable(
  "nahradnici",
  {
    expeditionId: text("expedition_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  },
  (tabulka) => [primaryKey({ columns: [tabulka.expeditionId, tabulka.userId] })],
);
