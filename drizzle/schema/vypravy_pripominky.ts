/**
 * Records which trip date the day-before reminder was already sent for.
 * A separate table, so code deployed before the migration only skips reminders.
 * When the trip moves to another date, the row is overwritten and a new
 * reminder goes out for the new date.
 * Migration: drizzle/migrations/0030_vypravy_pripominky.sql
 */
import { date, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const vypravyPripominky = pgTable("vypravy_pripominky", {
  /** FK → expeditions(id) ON DELETE CASCADE lives in the SQL migration. */
  expeditionId: text("expedition_id").primaryKey(),
  /** Trip start date the reminder was sent for (YYYY-MM-DD). */
  datum: date("datum").notNull(),
  odeslanoAt: timestamp("odeslano_at", { withTimezone: true }).notNull().defaultNow(),
});
