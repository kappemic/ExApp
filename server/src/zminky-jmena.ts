/**
 * Mention tokens as names for text that leaves the app (push, Discord).
 * Fail-open: without the database people show as "Člen", never as an id.
 */
import { inArray } from "drizzle-orm";
import { users } from "../../drizzle/schema/users";
import { jmenaPodleId, rozparsujZminky, zminkyNaJmena } from "../../src/shared/zminky";
import { getDb } from "./db";

export async function textSeJmeny(text: string): Promise<string> {
  const ids = rozparsujZminky(text).flatMap((zminka) =>
    zminka.userId === undefined ? [] : [zminka.userId],
  );
  if (ids.length === 0) return zminkyNaJmena(text);
  try {
    const radky = await getDb()
      .select({ id: users.id, jmeno: users.jmeno, prijmeni: users.prijmeni })
      .from(users)
      .where(inArray(users.id, ids));
    const lide = radky
      .map((radek) => ({ id: radek.id, jmeno: `${radek.jmeno} ${radek.prijmeni}`.trim().replace(/\s+/g, " ") }))
      .filter((clovek) => clovek.jmeno.length > 0);
    return zminkyNaJmena(text, jmenaPodleId(lide));
  } catch {
    return zminkyNaJmena(text);
  }
}
