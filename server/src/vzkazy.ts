/** Vzkazy k přihláškám. Číst je smí jen organizátor výpravy. */
import { inArray, sql } from "drizzle-orm";
import { vzkazyPrihlasek } from "../../drizzle/schema/vzkazy_prihlasek";
import type { ApiUcastnik } from "../../src/shared/api-types";
import type { Db } from "./db";

let tabulkaExistuje = false;

/** Před migrací 0037 funguje přihlašování dál, jen se vzkaz neuloží. */
async function maVzkazy(db: Db): Promise<boolean> {
  if (tabulkaExistuje) return true;
  const { rows } = await db.execute(sql`SELECT to_regclass('public.vzkazy_prihlasek') IS NOT NULL AS je`);
  tabulkaExistuje = (rows[0] as { je?: unknown } | undefined)?.je === true;
  return tabulkaExistuje;
}

export async function ulozVzkaz(tx: Db, participantId: string, text: string): Promise<void> {
  if (await maVzkazy(tx)) await tx.insert(vzkazyPrihlasek).values({ participantId, text });
}

/** Doplní vzkazy k účastníkům, ale jen když se dívá organizátor výpravy. */
export async function doplnVzkazy(
  db: Db,
  ucastnici: ApiUcastnik[],
  organizatorId: string | null | undefined,
  ctenarId: string,
): Promise<ApiUcastnik[]> {
  if (ucastnici.length === 0 || organizatorId !== ctenarId || !(await maVzkazy(db))) return ucastnici;
  const radky = await db
    .select({ participantId: vzkazyPrihlasek.participantId, text: vzkazyPrihlasek.text })
    .from(vzkazyPrihlasek)
    .where(
      inArray(
        vzkazyPrihlasek.participantId,
        ucastnici.map((ucastnik) => ucastnik.id),
      ),
    );
  const vzkazy = new Map(radky.map((radek) => [radek.participantId, radek.text]));
  return ucastnici.map((ucastnik) => {
    const vzkaz = vzkazy.get(ucastnik.id);
    return vzkaz === undefined ? ucastnik : { ...ucastnik, vzkaz };
  });
}
