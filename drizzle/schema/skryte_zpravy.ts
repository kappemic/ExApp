/**
 * "Smazat u mě": a message hidden for one account only.
 * `druh` matches zprava_prilohy: zprava | soukroma | skupina.
 * Migration: drizzle/migrations/0031_akce_zprav.sql
 */
import { pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

export const skryteZpravy = pgTable(
  "skryte_zpravy",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    druh: text("druh").notNull(),
    zpravaId: uuid("zprava_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (tabulka) => [primaryKey({ columns: [tabulka.userId, tabulka.druh, tabulka.zpravaId] })],
);
