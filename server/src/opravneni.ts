/**
 * Who sees and does what, read from `opravneni_nastaveni` (main admin sets it).
 *
 * Guards ask here on every write. The row is cached for a short while, so a
 * change shows up within seconds without a DB read per request; saving drops
 * the cache at once. A missing table or a dead read falls back to the
 * defaults, which match the app's behaviour before the setting existed.
 */
import { eq } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import { opravneniNastaveni } from "../../drizzle/schema/opravneni_nastaveni";
import {
  KLICE_OPRAVNENI,
  VYCHOZI_OPRAVNENI,
  doplnOpravneni,
  opravneniProUroven,
  splnujeUroven,
  urovenProfilu,
  type KlicOpravneni,
  type MojeOpravneni,
  type OpravneniNastaveni,
} from "../../src/shared/api-types";
import { vyzadujPrihlaseni, type AutentizovanyRequest, type SessionUzivatel } from "./auth";
import { posliChybu } from "./chyby";
import { getDb, type Db } from "./db";

const PLATNOST_CACHE_MS = 15_000;

let cache: { nastaveni: OpravneniNastaveni; do: number } | null = null;

/** Jen pro testy: zahodí cache. */
export function zahodCacheOpravneni(): void {
  cache = null;
}

export async function nactiOpravneni(db: Db, ted: number = Date.now()): Promise<OpravneniNastaveni> {
  if (cache !== null && cache.do > ted) return cache.nastaveni;
  let nastaveni: OpravneniNastaveni;
  try {
    const radky = await db
      .select({ data: opravneniNastaveni.data })
      .from(opravneniNastaveni)
      .where(eq(opravneniNastaveni.id, 1))
      .limit(1);
    nastaveni = doplnOpravneni(radky[0]?.data);
  } catch {
    nastaveni = { ...VYCHOZI_OPRAVNENI };
  }
  cache = { nastaveni, do: ted + PLATNOST_CACHE_MS };
  return nastaveni;
}

/** Uloží změnu. Do DB jdou jen hodnoty, které se liší od výchozích. */
export async function ulozOpravneni(
  db: Db,
  zmena: Partial<OpravneniNastaveni>,
): Promise<OpravneniNastaveni> {
  cache = null;
  const nove: OpravneniNastaveni = { ...(await nactiOpravneni(db)), ...zmena };
  const data: Partial<OpravneniNastaveni> = {};
  for (const klic of KLICE_OPRAVNENI) {
    if (nove[klic] !== VYCHOZI_OPRAVNENI[klic]) data[klic] = nove[klic];
  }
  await db
    .insert(opravneniNastaveni)
    .values({ id: 1, data, updatedAt: new Date() })
    .onConflictDoUpdate({ target: opravneniNastaveni.id, set: { data, updatedAt: new Date() } });
  cache = null;
  return nove;
}

export function urovenUzivatele(uzivatel: SessionUzivatel): ReturnType<typeof urovenProfilu> {
  return urovenProfilu({
    clenstvi: uzivatel.clenstvi,
    funkce: uzivatel.funkce,
    isAdmin: uzivatel.isAdmin,
    isSuperadmin: uzivatel.isSuperadmin,
  });
}

export function opravneniProUzivatele(
  nastaveni: OpravneniNastaveni,
  uzivatel: SessionUzivatel,
): MojeOpravneni {
  return opravneniProUroven(nastaveni, urovenUzivatele(uzivatel));
}

export async function mojeOpravneni(db: Db, uzivatel: SessionUzivatel): Promise<MojeOpravneni> {
  return opravneniProUzivatele(await nactiOpravneni(db), uzivatel);
}

export async function maOpravneni(db: Db, uzivatel: SessionUzivatel, klic: KlicOpravneni): Promise<boolean> {
  return splnujeUroven(urovenUzivatele(uzivatel), (await nactiOpravneni(db))[klic]);
}

/** Middleware: přihlášený uživatel s daným oprávněním, jinak 401 / 403. */
export function vyzadujOpravneni(klic: KlicOpravneni, zprava: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const uzivatel = (req as AutentizovanyRequest).uzivatel;
          if (!(await maOpravneni(getDb(), uzivatel, klic))) {
            posliChybu(res, "ZAKAZANO", zprava);
            return;
          }
          next();
        })();
      });
    })();
  };
}
