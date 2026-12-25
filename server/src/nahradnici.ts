/**
 * Obsazování míst na výpravě a pořadník náhradníků.
 *
 * Každá změna obsazenosti nejdřív zamkne řádek výpravy a teprve pak počítá
 * místa, vždy v samostatném dotazu. V jednom dotazu to nestačí: kdo čekal na
 * zámek, viděl by počet z doby, kdy dotaz začal, a místo by dostali dva lidé.
 */
import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { expeditions, type ExpeditionRow } from "../../drizzle/schema/expeditions";
import { nahradnici } from "../../drizzle/schema/nahradnici";
import { participants } from "../../drizzle/schema/participants";
import { users } from "../../drizzle/schema/users";
import type { ApiNahradnik } from "../../src/shared/api-types";
import { jeUnikatniKolize } from "./bff-sdilene";
import type { Db } from "./db";
import { verejnyAvatarUrl } from "./diskuze";
import { dnesniDatumYmd } from "./vyprava-termin";
import { spocitejUcastniky, synchronizujPocet } from "./vypravy";
import { ulozVzkaz } from "./vzkazy";

/** Kdo z pořadníku právě dostal místo. */
export interface Posun {
  expeditionId: string;
  userIds: string[];
}

let tabulkaExistuje = false;

/** Před migrací 0035 funguje přihlašování dál, jen bez pořadníku. */
async function maPoradnik(db: Db): Promise<boolean> {
  if (tabulkaExistuje) return true;
  const { rows } = await db.execute(sql`SELECT to_regclass('public.nahradnici') IS NOT NULL AS je`);
  tabulkaExistuje = (rows[0] as { je?: unknown } | undefined)?.je === true;
  return tabulkaExistuje;
}

/** Pořadník platí do dne před výpravou. V den odjezdu už nikoho nepřihlásí bez zeptání. */
export function poradnikBezi(
  vyprava: { stav: string; datum: string },
  dnes: string = dnesniDatumYmd(),
): boolean {
  return vyprava.stav !== "proběhlá" && vyprava.datum.slice(0, 10) > dnes;
}

/** Zámek platí do konce transakce. */
async function zamkniVypravu(
  tx: Db,
  expeditionId: string,
): Promise<{ stav: string; datum: string; kapacitaCelkem: number } | null> {
  const [radek] = await tx
    .select({
      stav: expeditions.stav,
      datum: expeditions.datum,
      kapacitaCelkem: expeditions.kapacitaCelkem,
    })
    .from(expeditions)
    .where(eq(expeditions.id, expeditionId))
    .for("update");
  return radek ?? null;
}

function radekPoradniku(expeditionId: string, userId: string) {
  return and(eq(nahradnici.expeditionId, expeditionId), eq(nahradnici.userId, userId));
}

export type VysledekObsazeni =
  | { stav: "prihlasen"; id: string; createdAt: Date; pocet: number }
  | { stav: "nahradnik" }
  | { stav: "plno" }
  | { stav: "kolize" };

/**
 * Volné místo člověk dostane hned. Když je plno a `smiCekat`, zařadí se na
 * konec pořadníku. `plno` = výprava je plná nebo mezitím zmizela.
 */
export async function obsadMisto(
  db: Db,
  expeditionId: string,
  userId: string,
  smiCekat: boolean,
  vzkaz: string | null = null,
): Promise<VysledekObsazeni> {
  try {
    return await db.transaction(async (tx): Promise<VysledekObsazeni> => {
      const vyprava = await zamkniVypravu(tx, expeditionId);
      if (vyprava === null) return { stav: "plno" };
      const poradnik = await maPoradnik(tx);
      const pocet = await spocitejUcastniky(tx, expeditionId);
      if (vyprava.kapacitaCelkem === 0 || pocet < vyprava.kapacitaCelkem) {
        const [prihlaska] = await tx
          .insert(participants)
          .values({ expeditionId, userId, clenId: null, status: "prihlasen" })
          .returning({ id: participants.id, createdAt: participants.createdAt });
        if (prihlaska === undefined) throw new Error("prázdný returning");
        if (vzkaz !== null) await ulozVzkaz(tx, prihlaska.id, vzkaz);
        if (poradnik) await tx.delete(nahradnici).where(radekPoradniku(expeditionId, userId));
        return { stav: "prihlasen", ...prihlaska, pocet: await synchronizujPocet(tx, expeditionId) };
      }
      if (!smiCekat || !poradnik || !poradnikBezi(vyprava)) return { stav: "plno" };
      const [uzJede] = await tx
        .select({ id: participants.id })
        .from(participants)
        .where(and(eq(participants.expeditionId, expeditionId), eq(participants.userId, userId)));
      if (uzJede !== undefined) return { stav: "kolize" };
      // Druhé klepnutí nesmí nikoho poslat na konec pořadníku.
      await tx.insert(nahradnici).values({ expeditionId, userId }).onConflictDoNothing();
      return { stav: "nahradnik" };
    });
  } catch (chyba: unknown) {
    if (jeUnikatniKolize(chyba)) return { stav: "kolize" };
    throw chyba;
  }
}

/** Volá se po dopsání člověka mimo pořadník, aby v něm nezůstal viset. */
export async function vyradNahradnika(db: Db, expeditionId: string, userId: string): Promise<void> {
  if (!(await maPoradnik(db))) return;
  await db.delete(nahradnici).where(radekPoradniku(expeditionId, userId));
}

/**
 * Přihlásí náhradníky na volná místa podle pořadí. Musí běžet ve stejné
 * transakci jako změna, která místo uvolnila. Vrací id nově přihlášených.
 */
export async function posunNahradniky(tx: Db, expeditionId: string): Promise<string[]> {
  const vyprava = await zamkniVypravu(tx, expeditionId);
  if (vyprava === null || !poradnikBezi(vyprava) || !(await maPoradnik(tx))) return [];
  const poradi = tx
    .select({ userId: nahradnici.userId })
    .from(nahradnici)
    .where(eq(nahradnici.expeditionId, expeditionId))
    .orderBy(asc(nahradnici.createdAt), asc(nahradnici.userId));
  const volno = vyprava.kapacitaCelkem - (await spocitejUcastniky(tx, expeditionId));
  if (vyprava.kapacitaCelkem !== 0 && volno <= 0) return [];
  const prvni = vyprava.kapacitaCelkem === 0 ? await poradi : await poradi.limit(volno);
  if (prvni.length === 0) return [];
  const ids = prvni.map((radek) => radek.userId);
  await tx
    .delete(nahradnici)
    .where(and(eq(nahradnici.expeditionId, expeditionId), inArray(nahradnici.userId, ids)));
  await tx
    .insert(participants)
    .values(ids.map((userId) => ({ expeditionId, userId, clenId: null, status: "prihlasen" })))
    .onConflictDoNothing();
  return ids;
}

/** Odebere jednu přihlášku a uvolněné místo dá náhradníkovi. Null = přihláška neexistuje. */
export async function uvolniMisto(
  db: Db,
  expeditionId: string,
  koho: { userId: string } | { ucastnikId: string },
): Promise<{ pocet: number; posunuti: string[] } | null> {
  return await db.transaction(async (tx) => {
    await zamkniVypravu(tx, expeditionId);
    const smazane = await tx
      .delete(participants)
      .where(
        and(
          eq(participants.expeditionId, expeditionId),
          "userId" in koho ? eq(participants.userId, koho.userId) : eq(participants.id, koho.ucastnikId),
        ),
      )
      .returning({ id: participants.id });
    if (smazane.length === 0) return null;
    const posunuti = await posunNahradniky(tx, expeditionId);
    return { pocet: await synchronizujPocet(tx, expeditionId), posunuti };
  });
}

/**
 * Uloží úpravu výpravy a na přidaná místa přihlásí náhradníky. Kapacita se
 * porovnává s počtem přihlášených pod zámkem, 0 = bez omezení. Null = výprava chybí.
 */
export async function ulozUpravuVypravy(
  db: Db,
  expeditionId: string,
  zmeny: Partial<ExpeditionRow>,
): Promise<{ radek: ExpeditionRow; pocet: number; posunuti: string[] } | "malaKapacita" | null> {
  return await db.transaction(async (tx) => {
    if ((await zamkniVypravu(tx, expeditionId)) === null) return null;
    const kapacita = zmeny.kapacitaCelkem ?? 0;
    if (kapacita !== 0 && kapacita < (await spocitejUcastniky(tx, expeditionId))) return "malaKapacita";
    if (Object.keys(zmeny).length > 0) {
      await tx.update(expeditions).set(zmeny).where(eq(expeditions.id, expeditionId));
    }
    // I bez změny kapacity: posunutý termín může pořadník znovu otevřít.
    const posunuti = await posunNahradniky(tx, expeditionId);
    const pocet = await synchronizujPocet(tx, expeditionId);
    const [radek] = await tx.select().from(expeditions).where(eq(expeditions.id, expeditionId));
    return radek === undefined ? null : { radek, pocet, posunuti };
  });
}

/**
 * Před smazáním účtu zamkne otevřené výpravy, na které člověk jede, čeká nebo
 * je pořádá. Výpravy se zamykají vždy dřív než účty a v pořadí podle id, jinak by
 * se mazání mohlo zablokovat s přihlašováním.
 */
export async function zamkniVypravyUctu(tx: Db, userId: string): Promise<string[]> {
  const ucasti = tx
    .select({ id: participants.expeditionId })
    .from(participants)
    .where(eq(participants.userId, userId));
  const cekani = tx
    .select({ id: nahradnici.expeditionId })
    .from(nahradnici)
    .where(eq(nahradnici.userId, userId));
  const radky = await tx
    .select({ id: expeditions.id })
    .from(expeditions)
    .where(
      and(
        ne(expeditions.stav, "proběhlá"),
        or(
          eq(expeditions.organizatorId, userId),
          inArray(expeditions.id, ucasti),
          (await maPoradnik(tx)) ? inArray(expeditions.id, cekani) : undefined,
        ),
      ),
    )
    .orderBy(asc(expeditions.id))
    .for("update");
  return radky.map((radek) => radek.id);
}

/** Po smazání účtu dá uvolněná místa náhradníkům. */
export async function posunPoSmazaniUctu(tx: Db, expeditionIds: readonly string[]): Promise<Posun[]> {
  const posuny: Posun[] = [];
  for (const expeditionId of expeditionIds) {
    const userIds = await posunNahradniky(tx, expeditionId);
    await synchronizujPocet(tx, expeditionId);
    if (userIds.length > 0) posuny.push({ expeditionId, userIds });
  }
  return posuny;
}

/** Pořadník pro detail výpravy. Null = výprava ho nemá (den odjezdu, archiv, chybí migrace). */
export async function nactiNahradniky(
  db: Db,
  vyprava: { id: string; stav: string; datum: string },
): Promise<ApiNahradnik[] | null> {
  if (!poradnikBezi(vyprava) || !(await maPoradnik(db))) return null;
  const radky = await db
    .select({
      userId: nahradnici.userId,
      createdAt: nahradnici.createdAt,
      jmeno: users.jmeno,
      prijmeni: users.prijmeni,
      email: users.email,
      avatarUrl: users.avatarUrl,
    })
    .from(nahradnici)
    .innerJoin(users, eq(users.id, nahradnici.userId))
    .where(eq(nahradnici.expeditionId, vyprava.id))
    .orderBy(asc(nahradnici.createdAt), asc(nahradnici.userId));
  return radky.map((radek) => ({
    userId: radek.userId as ApiNahradnik["userId"],
    jmeno: `${radek.jmeno} ${radek.prijmeni}`.trim().replace(/\s+/g, " ") || radek.email,
    avatarUrl: verejnyAvatarUrl(radek.avatarUrl),
    createdAt: radek.createdAt.toISOString(),
  }));
}

/** Účty v pořadníku, třeba kvůli oznámení o zrušení výpravy. */
export async function idNahradniku(db: Db, expeditionId: string): Promise<string[]> {
  if (!(await maPoradnik(db))) return [];
  const radky = await db
    .select({ userId: nahradnici.userId })
    .from(nahradnici)
    .where(eq(nahradnici.expeditionId, expeditionId));
  return radky.map((radek) => radek.userId);
}
