/**
 * Message for the trip organiser left at sign-up.
 * Migration: drizzle/migrations/0037_vzkazy_prihlasek.sql
 */
import { pgTable, text, uuid } from "drizzle-orm/pg-core";
import { participants } from "./participants";

export const vzkazyPrihlasek = pgTable("vzkazy_prihlasek", {
  participantId: uuid("participant_id")
    .primaryKey()
    .references(() => participants.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
});
