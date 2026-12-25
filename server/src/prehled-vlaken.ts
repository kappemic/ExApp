/**
 * Last message and unread count of every thread in one query, shared by
 * channels, private chats and groups. Each thread is looked up through its
 * (thread, created_at) index, so the cost follows the number of threads and
 * unread messages, not the length of the history.
 */
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "./db";

export interface ZdrojVlaken {
  /** Subquery with `klic` (conversation key) and `vazba` (value of `sloupec`). */
  vlakna: SQL;
  tabulka: SQL;
  sloupec: SQL;
}

export interface CtenarVlaken {
  /** Null = nobody signed in, the counts then mean nothing. */
  viewerId: string | null;
  precteni: Readonly<Record<string, string>>;
  /** Messages at or before this were never new for the account. */
  ucetOd: string | null;
}

export interface PosledniZpravaVlakna {
  klic: string;
  id: string;
  autorId: string | null;
  autorJmeno: string;
  text: string;
  createdAt: Date;
  neprectene: number;
}

/** Read marks as a SQL relation `(key, last_read)`. Empty input yields no rows. */
function poddotazPrecteni(precteni: Readonly<Record<string, string>>): SQL {
  const radky: SQL[] = [];
  for (const [key, iso] of Object.entries(precteni)) {
    if (iso.trim().length === 0) continue;
    const datum = new Date(iso);
    if (Number.isNaN(datum.getTime())) continue;
    radky.push(sql`(${key}, ${datum.toISOString()}::timestamptz)`);
  }
  if (radky.length === 0) {
    return sql`(SELECT NULL::text AS key, NULL::timestamptz AS last_read WHERE false)`;
  }
  return sql`(SELECT v.key, v.last_read FROM (VALUES ${sql.join(radky, sql`, `)}) AS v(key, last_read))`;
}

/** Threads without a visible message are left out. Same rules as `jeZpravaNeprectena`. */
export function dotazPrehleduVlaken(zdroj: ZdrojVlaken, ctenar: CtenarVlaken): SQL {
  return sql`
    SELECT v.klic, posledni.*, nove.pocet
    FROM ${zdroj.vlakna} AS v
    LEFT JOIN ${poddotazPrecteni(ctenar.precteni)} AS p ON p.key = v.klic
    CROSS JOIN LATERAL (
      SELECT z.id::text AS id, z.autor_id::text AS autor_id, z.autor_jmeno, z.text, z.created_at
      FROM ${zdroj.tabulka} AS z
      WHERE z.${zdroj.sloupec} = v.vazba AND z.smazano_at IS NULL
      ORDER BY z.created_at DESC, z.id DESC
      LIMIT 1
    ) AS posledni
    CROSS JOIN LATERAL (
      SELECT count(*)::int AS pocet
      FROM ${zdroj.tabulka} AS z
      WHERE z.${zdroj.sloupec} = v.vazba
        AND z.smazano_at IS NULL
        AND z.created_at > COALESCE(
          GREATEST(${ctenar.ucetOd}::timestamptz, p.last_read),
          '-infinity'::timestamptz
        )
        AND z.autor_id IS DISTINCT FROM ${ctenar.viewerId}::uuid
    ) AS nove
  `;
}

export async function nactiPrehledVlaken(
  db: Db,
  zdroj: ZdrojVlaken,
  ctenar: CtenarVlaken,
): Promise<PosledniZpravaVlakna[]> {
  const { rows } = await db.execute(dotazPrehleduVlaken(zdroj, ctenar));
  return rows.flatMap((radek) => {
    const { klic, id, autor_id: autorId, autor_jmeno: autorJmeno, text, created_at: cas, pocet } = radek;
    if (typeof klic !== "string" || typeof id !== "string" || typeof text !== "string") return [];
    const createdAt = cas instanceof Date ? cas : new Date(typeof cas === "string" ? cas : NaN);
    if (Number.isNaN(createdAt.getTime())) return [];
    return [
      {
        klic,
        id,
        autorId: typeof autorId === "string" ? autorId : null,
        autorJmeno: typeof autorJmeno === "string" ? autorJmeno : "",
        text,
        createdAt,
        neprectene: Number(pocet) || 0,
      },
    ];
  });
}
