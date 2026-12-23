/**
 * Message state on top of the per-thread mappers: deleted-for-everyone
 * tombstones, "delete for me" hiding, reply quotes and the edit mark.
 * One place for all three message tables (zprava, soukroma, skupina).
 */
import { zkratSeZminkami } from "../../src/shared/zminky";
import { and, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { skupinaZpravy } from "../../drizzle/schema/chat_skupiny";
import { skryteZpravy } from "../../drizzle/schema/skryte_zpravy";
import { soukromeZpravy } from "../../drizzle/schema/soukrome_zpravy";
import { zpravy } from "../../drizzle/schema/zpravy";
import type { ApiCitace, ApiZprava, DruhZpravy } from "../../src/shared/api-types";
import { nactiAnkety } from "./ankety";
import type { Db } from "./db";
import type { VysledekTelaZpravy } from "./zprava-prilohy";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function jeUuidZpravy(hodnota: string): boolean {
  return UUID.test(hodnota);
}

/** Row fields shared by all message tables. */
export interface RadekZpravy {
  id: string;
  autorId: string | null;
  autorJmeno: string;
  text: string;
  createdAt: Date;
  smazanoAt: Date | null;
  odpovedNaId: string | null;
  upravenoAt: Date | null;
  /** Conversation key for live events (general, expedice:<id>, soukrome:…, skupina:<id>). */
  klic: string;
}

/** Thread a reply must stay inside. */
export type RozsahVlakna =
  | { druh: "zprava"; kanal: string; expediceId: string | null }
  | { druh: "soukroma"; klic: string }
  | { druh: "skupina"; skupinaId: string };

export async function nactiRadkyZprav(
  db: Db,
  druh: DruhZpravy,
  ids: readonly string[],
): Promise<RadekZpravy[]> {
  const platne = [...new Set(ids.filter(jeUuidZpravy))];
  if (platne.length === 0) return [];
  if (druh === "zprava") {
    const radky = await db.select().from(zpravy).where(inArray(zpravy.id, platne));
    return radky.map((radek) => ({
      ...radek,
      klic: radek.kanal === "expedice" && radek.expediceId !== null ? `expedice:${radek.expediceId}` : radek.kanal,
    }));
  }
  if (druh === "soukroma") {
    const radky = await db.select().from(soukromeZpravy).where(inArray(soukromeZpravy.id, platne));
    return radky.map((radek) => ({ ...radek }));
  }
  const radky = await db.select().from(skupinaZpravy).where(inArray(skupinaZpravy.id, platne));
  return radky.map((radek) => ({ ...radek, klic: `skupina:${radek.skupinaId}` }));
}

function nahledCitace(text: string): string {
  const cisty = text.replace(/\s+/g, " ").trim();
  if (cisty.length === 0) return "Příloha";
  return zkratSeZminkami(cisty);
}

/**
 * Applies tombstones, hiding and quotes to an already mapped thread page.
 * Hidden messages are dropped; deleted ones keep their place with empty
 * text and attachments so the thread can show "Zpráva byla smazána".
 */
export async function doplnStavZprav(
  db: Db,
  druh: DruhZpravy,
  seznam: readonly ApiZprava[],
  userId: string | null,
): Promise<ApiZprava[]> {
  if (seznam.length === 0) return [];
  const ids = seznam.map((zprava) => zprava.id).filter(jeUuidZpravy);
  const [radky, ankety, skryte] = await Promise.all([
    nactiRadkyZprav(db, druh, ids),
    nactiAnkety(db, druh, ids, userId),
    userId === null || ids.length === 0
      ? Promise.resolve<{ zpravaId: string }[]>([])
      : db
          .select({ zpravaId: skryteZpravy.zpravaId })
          .from(skryteZpravy)
          .where(
            and(
              eq(skryteZpravy.userId, userId),
              eq(skryteZpravy.druh, druh),
              inArray(skryteZpravy.zpravaId, ids),
            ),
          ),
  ]);
  const skryteId = new Set(skryte.map((radek) => radek.zpravaId.toLowerCase()));
  const podleId = new Map(radky.map((radek) => [radek.id.toLowerCase(), radek]));
  const citovaneId = radky
    .map((radek) => radek.odpovedNaId)
    .filter((id): id is string => id !== null);
  const citovane = new Map(
    (await nactiRadkyZprav(db, druh, citovaneId)).map((radek) => [radek.id.toLowerCase(), radek]),
  );
  const jmenaNaStrance = new Map(seznam.map((zprava) => [zprava.id.toLowerCase(), zprava.authorName]));

  const vysledek: ApiZprava[] = [];
  for (const zprava of seznam) {
    const klic = zprava.id.toLowerCase();
    if (skryteId.has(klic)) continue;
    const radek = podleId.get(klic);
    if (radek === undefined) {
      vysledek.push(zprava);
      continue;
    }
    if (radek.smazanoAt !== null) {
      vysledek.push({ ...zprava, text: "", prilohy: [], smazana: true, upravenoAt: null, odpovedNa: null });
      continue;
    }
    const citovany = radek.odpovedNaId === null ? undefined : citovane.get(radek.odpovedNaId.toLowerCase());
    const odpovedNa: ApiCitace | null =
      citovany === undefined
        ? null
        : {
            id: citovany.id,
            authorName:
              jmenaNaStrance.get(citovany.id.toLowerCase()) ??
              (citovany.autorJmeno.trim().length > 0 ? citovany.autorJmeno.trim() : "Bývalý člen"),
            text: citovany.smazanoAt === null ? nahledCitace(citovany.text) : "",
            smazana: citovany.smazanoAt !== null,
          };
    vysledek.push({
      ...zprava,
      upravenoAt: radek.upravenoAt === null ? null : radek.upravenoAt.toISOString(),
      odpovedNa,
      anketa: ankety.get(klic) ?? null,
    });
  }
  return vysledek;
}

/** Optional `odpovedNaId` from a JSON or multipart message body. "" = none. */
export function ctiOdpovedNaId(nactene: VysledekTelaZpravy): string {
  if (!nactene.ok) return "";
  if (nactene.zdroj === "json") {
    const telo: unknown = nactene.telo;
    if (typeof telo !== "object" || telo === null) return "";
    const hodnota = (telo as Record<string, unknown>)["odpovedNaId"];
    return typeof hodnota === "string" ? hodnota.trim() : "";
  }
  return nactene.data.pole.odpovedNaId;
}

/**
 * Reply target must be a live message in the same thread.
 * Returns the id to store, null for "no reply", or false when invalid.
 */
export async function overOdpoved(
  db: Db,
  rozsah: RozsahVlakna,
  id: string,
): Promise<string | null | false> {
  if (id.length === 0) return null;
  if (!jeUuidZpravy(id)) return false;
  let podminka: SQL | undefined;
  if (rozsah.druh === "zprava") {
    podminka = and(
      eq(zpravy.id, id),
      eq(zpravy.kanal, rozsah.kanal),
      rozsah.expediceId === null ? isNull(zpravy.expediceId) : eq(zpravy.expediceId, rozsah.expediceId),
      isNull(zpravy.smazanoAt),
    );
    const radky = await db.select({ id: zpravy.id }).from(zpravy).where(podminka).limit(1);
    return radky.length > 0 ? id : false;
  }
  if (rozsah.druh === "soukroma") {
    podminka = and(eq(soukromeZpravy.id, id), eq(soukromeZpravy.klic, rozsah.klic), isNull(soukromeZpravy.smazanoAt));
    const radky = await db.select({ id: soukromeZpravy.id }).from(soukromeZpravy).where(podminka).limit(1);
    return radky.length > 0 ? id : false;
  }
  podminka = and(
    eq(skupinaZpravy.id, id),
    eq(skupinaZpravy.skupinaId, rozsah.skupinaId),
    isNull(skupinaZpravy.smazanoAt),
  );
  const radky = await db.select({ id: skupinaZpravy.id }).from(skupinaZpravy).where(podminka).limit(1);
  return radky.length > 0 ? id : false;
}

export const HLASKA_SPATNA_ODPOVED = "Zpráva, na kterou odpovídáš, už ve vlákně není." as const;
