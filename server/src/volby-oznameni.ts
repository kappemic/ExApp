/**
 * Co kdo nechce dostávat. Rozhoduje se tady a jen tady, těsně před odesláním,
 * takže se na volbu nedá zapomenout u jednotlivého oznámení.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { konverzaceZtlumene, oznameniVypnuta } from "../../drizzle/schema/volby_oznameni";
import { DRUHY_OZNAMENI, type DruhOznameni } from "../../src/shared/api-typy/volby-oznameni";
import type { Db } from "./db";

/** `vzdy` je pro to, co vypnout nejde: náhradník se dozví, že jede. */
export interface UrceniOznameni {
  druh: DruhOznameni | "vzdy";
  /** Klíč konverzace, ze které oznámení je. */
  konverzace?: string;
}

let tabulkyExistuji = false;

/** Před migrací 0036 chodí všechno jako dřív. */
async function maVolby(db: Db): Promise<boolean> {
  if (tabulkyExistuji) return true;
  const { rows } = await db.execute(
    sql`SELECT to_regclass('public.oznameni_vypnuta') IS NOT NULL AND to_regclass('public.konverzace_ztlumene') IS NOT NULL AS je`,
  );
  tabulkyExistuji = (rows[0] as { je?: unknown } | undefined)?.je === true;
  return tabulkyExistuji;
}

/** Příjemci bez těch, kdo tenhle druh vypnuli nebo konverzaci ztlumili. */
export async function ponechZajemce(
  db: Db,
  prijemci: readonly string[],
  urceni: UrceniOznameni,
): Promise<string[]> {
  const { druh, konverzace } = urceni;
  if (prijemci.length === 0 || druh === "vzdy" || !(await maVolby(db))) return [...prijemci];
  const vypnuli = await db
    .select({ userId: oznameniVypnuta.userId })
    .from(oznameniVypnuta)
    .where(and(eq(oznameniVypnuta.druh, druh), inArray(oznameniVypnuta.userId, [...prijemci])));
  const ztlumili =
    konverzace === undefined
      ? []
      : await db
          .select({ userId: konverzaceZtlumene.userId })
          .from(konverzaceZtlumene)
          .where(
            and(
              eq(konverzaceZtlumene.conversationKey, konverzace),
              inArray(konverzaceZtlumene.userId, [...prijemci]),
            ),
          );
  // Id v klíči soukromého chatu můžou mít jinou velikost písmen než v databázi.
  const nechteji = new Set([...vypnuli, ...ztlumili].map((radek) => radek.userId.toLowerCase()));
  return prijemci.filter((id) => !nechteji.has(id.toLowerCase()));
}

export async function nactiVypnute(db: Db, userId: string): Promise<DruhOznameni[]> {
  if (!(await maVolby(db))) return [];
  const radky = await db
    .select({ druh: oznameniVypnuta.druh })
    .from(oznameniVypnuta)
    .where(eq(oznameniVypnuta.userId, userId));
  return DRUHY_OZNAMENI.filter((druh) => radky.some((radek) => radek.druh === druh));
}

export async function ulozVolbu(
  db: Db,
  userId: string,
  druh: DruhOznameni,
  zapnuto: boolean,
): Promise<void> {
  if (zapnuto) {
    await db
      .delete(oznameniVypnuta)
      .where(and(eq(oznameniVypnuta.userId, userId), eq(oznameniVypnuta.druh, druh)));
    return;
  }
  await db.insert(oznameniVypnuta).values({ userId, druh }).onConflictDoNothing();
}

export async function nactiZtlumene(db: Db, userId: string): Promise<Set<string>> {
  if (!(await maVolby(db))) return new Set();
  const radky = await db
    .select({ key: konverzaceZtlumene.conversationKey })
    .from(konverzaceZtlumene)
    .where(eq(konverzaceZtlumene.userId, userId));
  return new Set(radky.map((radek) => radek.key));
}

export async function ulozZtlumeni(
  db: Db,
  userId: string,
  key: string,
  ztlumeno: boolean,
): Promise<void> {
  if (!ztlumeno) {
    await db
      .delete(konverzaceZtlumene)
      .where(and(eq(konverzaceZtlumene.userId, userId), eq(konverzaceZtlumene.conversationKey, key)));
    return;
  }
  await db.insert(konverzaceZtlumene).values({ userId, conversationKey: key }).onConflictDoNothing();
}
