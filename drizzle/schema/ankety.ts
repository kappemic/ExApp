/**
 * Polls in chat messages. `druh` + `zprava_id` point to one of the three
 * message tables, same as zprava_prilohy. The question is the message text.
 * Migration: drizzle/migrations/0032_ankety.sql
 */
import { boolean, integer, pgTable, primaryKey, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

export const ankety = pgTable(
  "ankety",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    druh: text("druh").notNull(),
    zpravaId: uuid("zprava_id").notNull(),
    moznosti: text("moznosti").array().notNull(),
    vicOdpovedi: boolean("vic_odpovedi").notNull().default(false),
    /** NULL = no end. */
    konec: timestamp("konec", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (tabulka) => [unique("ankety_druh_zprava_key").on(tabulka.druh, tabulka.zpravaId)],
);

export const anketaHlasy = pgTable(
  "anketa_hlasy",
  {
    anketaId: uuid("anketa_id")
      .notNull()
      .references(() => ankety.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Index into `ankety.moznosti`. */
    moznost: integer("moznost").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (tabulka) => [primaryKey({ columns: [tabulka.anketaId, tabulka.userId, tabulka.moznost] })],
);

export type AnketaRow = typeof ankety.$inferSelect;
