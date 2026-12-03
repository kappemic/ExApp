/**
 * Discord message switches, a single row (id = 1).
 * Migration: drizzle/migrations/0028_discord_nastaveni.sql
 */
import { boolean, pgTable, smallint, timestamp } from "drizzle-orm/pg-core";

export const discordNastaveni = pgTable("discord_nastaveni", {
  id: smallint("id").primaryKey().default(1),
  novaVyprava: boolean("nova_vyprava").notNull().default(true),
  zmenaVypravy: boolean("zmena_vypravy").notNull().default(true),
  zrusenaVyprava: boolean("zrusena_vyprava").notNull().default(true),
  oznameni: boolean("oznameni").notNull().default(true),
  /** Migrace 0029. */
  dulezite: boolean("dulezite").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type DiscordNastaveniRow = typeof discordNastaveni.$inferSelect;
