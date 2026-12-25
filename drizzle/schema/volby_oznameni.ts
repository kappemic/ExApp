/**
 * Notifications a member switched off and conversations they muted.
 * A row means "off". Migration: drizzle/migrations/0036_volby_oznameni.sql
 */
import { pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { DruhOznameni } from "../../src/shared/api-typy/volby-oznameni";
import { users } from "./users";

export const oznameniVypnuta = pgTable(
  "oznameni_vypnuta",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    druh: text("druh").$type<DruhOznameni>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (tabulka) => [primaryKey({ columns: [tabulka.userId, tabulka.druh] })],
);

export const konverzaceZtlumene = pgTable(
  "konverzace_ztlumene",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Same keys as konverzace_precteni. */
    conversationKey: text("conversation_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (tabulka) => [primaryKey({ columns: [tabulka.userId, tabulka.conversationKey] })],
);
