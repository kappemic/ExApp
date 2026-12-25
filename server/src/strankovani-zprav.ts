/**
 * Paging shared by all message threads (zpravy, soukrome_zpravy, skupina_zpravy).
 * One query contract: `?limit`, `?cursor`, `?tail=1`.
 */
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { skupinaZpravy } from "../../drizzle/schema/chat_skupiny";
import type { soukromeZpravy } from "../../drizzle/schema/soukrome_zpravy";
import type { zpravy } from "../../drizzle/schema/zpravy";
import { VALIDACE } from "../../src/shared/api-types";
import type { Db } from "./db";

export interface StrankaDotaz {
  limit: number;
  /** Message id, null = from the start (or from the end with `konec`). */
  cursor: string | null;
  /** Backward walk: the page ends at the cursor, or at the end of the thread. */
  konec: boolean;
}

export type VysledekDotazuStranky =
  | { ok: true; stranka: StrankaDotaz }
  | { ok: false; chybyPoli: Record<string, string[]> };

function ctiLimit(surovy: unknown): number | null {
  if (surovy === undefined || surovy === null) return VALIDACE.zpravyLimitDefault;
  if (typeof surovy !== "string") return null;
  const cisty = surovy.trim();
  if (cisty.length === 0) return VALIDACE.zpravyLimitDefault;
  const cislo = Number(cisty);
  if (!Number.isInteger(cislo) || cislo < 1 || cislo > VALIDACE.zpravyLimitMax) return null;
  return cislo;
}

/** Reads the paging part of a thread query. Default 50 messages, 100 at most. */
export function ctiStrankuZprav(dotaz: Record<string, unknown>): VysledekDotazuStranky {
  const surovyCursor = dotaz["cursor"];
  if (surovyCursor !== undefined && surovyCursor !== null && typeof surovyCursor !== "string") {
    return { ok: false, chybyPoli: { cursor: ["Kurzor musí být text."] } };
  }
  const limit = ctiLimit(dotaz["limit"]);
  if (limit === null) {
    return { ok: false, chybyPoli: { limit: ["Počet zpráv musí být od 1 do 100."] } };
  }
  const cursor = typeof surovyCursor === "string" ? surovyCursor.trim() : "";
  return {
    ok: true,
    stranka: {
      limit,
      cursor: cursor.length === 0 ? null : cursor,
      konec: dotaz["tail"] === "1" || dotaz["tail"] === "true",
    },
  };
}

/**
 * Private and group threads used to return everything. A client from before
 * paging sends no parameters and shows the page as the whole thread, so it
 * gets the newest messages, not the oldest ones.
 */
export function ctiStrankuCelehoVlakna(dotaz: Record<string, unknown>): VysledekDotazuStranky {
  if (dotaz["limit"] === undefined && dotaz["cursor"] === undefined && dotaz["tail"] === undefined) {
    return { ok: true, stranka: { limit: VALIDACE.zpravyLimitMax, cursor: null, konec: true } };
  }
  return ctiStrankuZprav(dotaz);
}

type TabulkaZprav = typeof zpravy | typeof soukromeZpravy | typeof skupinaZpravy;

const UUID_ZPRAVY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One page of a thread, always in ASC order.
 * Forward: messages after the cursor, `nextCursor` = last id when more follow.
 * `konec`: messages before the cursor (or the newest), `nextCursor` = first id
 * when older ones remain.
 * An unknown cursor starts a forward walk over and ends a backward one.
 */
export async function nactiStrankuZprav<T extends TabulkaZprav>(
  db: Db,
  tabulka: T,
  filtr: SQL | undefined,
  { limit, cursor, konec }: StrankaDotaz,
): Promise<{ radky: T["$inferSelect"][]; nextCursor: string | null }> {
  let where = filtr;
  if (cursor !== null) {
    const kotva = UUID_ZPRAVY.test(cursor)
      ? await db
          .select({ id: tabulka.id })
          .from(tabulka as PgTable)
          .where(and(filtr, eq(tabulka.id, cursor)))
          .limit(1)
      : [];
    if (kotva.length > 0) {
      // The anchor time stays in SQL: a JS Date drops the microseconds and
      // the comparison would repeat or skip messages around the page edge.
      const pozice = sql`(${tabulka.createdAt}, ${tabulka.id})`;
      const poziceKotvy = sql`(SELECT k.created_at, k.id FROM ${tabulka} k WHERE k.id = ${cursor})`;
      where = and(filtr, konec ? sql`${pozice} < ${poziceKotvy}` : sql`${pozice} > ${poziceKotvy}`);
    } else if (konec) {
      return { radky: [], nextCursor: null };
    }
  }
  const smer = konec ? desc : asc;
  const nactene = (await db
    .select()
    .from(tabulka as PgTable)
    .where(where)
    .orderBy(smer(tabulka.createdAt), smer(tabulka.id))
    .limit(limit + 1)) as T["$inferSelect"][];
  const radky = nactene.slice(0, limit);
  const krajni = radky[radky.length - 1];
  const nextCursor = nactene.length > limit && krajni !== undefined ? krajni.id : null;
  if (konec) radky.reverse();
  return { radky, nextCursor };
}
