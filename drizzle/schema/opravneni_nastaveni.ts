/**
 * Who sees and does what, a single row (id = 1). `data` is a partial map
 * item → level; missing keys mean the default (src/shared/api-typy/opravneni.ts).
 * Migration: drizzle/migrations/0029_opravneni_dulezite.sql
 */
import { jsonb, pgTable, smallint, timestamp } from "drizzle-orm/pg-core";

export const opravneniNastaveni = pgTable("opravneni_nastaveni", {
  id: smallint("id").primaryKey().default(1),
  data: jsonb("data").notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
