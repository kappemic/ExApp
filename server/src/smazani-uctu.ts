/**
 * Smazání vlastního účtu. Údaje, přihlášky, hlasy a tokeny zmizí přes ON DELETE
 * CASCADE. Zprávy a fotky patří klubu a zůstanou, jen bez jména autora.
 */
import { eq } from "drizzle-orm";
import { skupinaZpravy } from "../../drizzle/schema/chat_skupiny";
import { soukromeZpravy } from "../../drizzle/schema/soukrome_zpravy";
import { users } from "../../drizzle/schema/users";
import { zpravy } from "../../drizzle/schema/zpravy";
import type { Db } from "./db";
import { posunPoSmazaniUctu, zamkniVypravyUctu, type Posun } from "./nahradnici";

export type VysledekSmazaniUctu =
  /** `posuny` = náhradníci, kteří dostali uvolněná místa. */
  | { stav: "smazano"; posuny: Posun[] }
  | { stav: "posledniSuperadmin" }
  | { stav: "chybi" };

export async function smazVlastniUcet(db: Db, id: string): Promise<VysledekSmazaniUctu> {
  return await db.transaction(async (tx): Promise<VysledekSmazaniUctu> => {
    const vypravy = await zamkniVypravyUctu(tx, id);
    // Zámek na hlavních adminech: dva, kteří se mažou naráz, nesmí zmizet oba.
    const hlavni = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.isSuperadmin, true))
      .orderBy(users.id)
      .for("update");
    if (hlavni.length === 1 && hlavni[0]?.id === id) return { stav: "posledniSuperadmin" };

    // Otisk jména u zpráv by smazání účtu přežil.
    await tx.update(zpravy).set({ autorJmeno: "" }).where(eq(zpravy.autorId, id));
    await tx.update(soukromeZpravy).set({ autorJmeno: "" }).where(eq(soukromeZpravy.autorId, id));
    await tx.update(skupinaZpravy).set({ autorJmeno: "" }).where(eq(skupinaZpravy.autorId, id));

    const smazane = await tx.delete(users).where(eq(users.id, id)).returning({ id: users.id });
    if (smazane.length === 0) return { stav: "chybi" };
    return { stav: "smazano", posuny: await posunPoSmazaniUctu(tx, vypravy) };
  });
}
