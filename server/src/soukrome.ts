/**
 * Private 1:1 threads. The pair key is shared; a third account gets nothing.
 */
import { doplnStavZprav } from "./zpravy-stav";
import { eq, inArray, sql } from "drizzle-orm";
import { soukromeZpravy, type SoukromaZprava } from "../../drizzle/schema/soukrome_zpravy";
import { users } from "../../drizzle/schema/users";
import type { ApiKonverzace, ApiZprava, ApiZpravaPriloha } from "../../src/shared/api-types";
import {
  jeUcastnikSoukromeho,
  partnerSoukromeho,
} from "../../src/shared/soukromy-klic";
import type { Db } from "./db";
import { slozAuthorName, verejnyAvatarUrl, type ProfilProJmeno } from "./diskuze";
import { nactiPrehledVlaken } from "./prehled-vlaken";
import { nactiStrankuZprav, type StrankaDotaz } from "./strankovani-zprav";
import { nactiMapuPriloh } from "./zprava-prilohy";

export async function nactiProfily(
  db: Db,
  ids: ReadonlyArray<string>,
): Promise<Map<string, ProfilProJmeno>> {
  const mapa = new Map<string, ProfilProJmeno>();
  const unikatni = [...new Set(ids)];
  if (unikatni.length === 0) return mapa;
  const radky = await db
    .select({
      id: users.id,
      jmeno: users.jmeno,
      prijmeni: users.prijmeni,
      discordNick: users.discordNick,
      email: users.email,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(inArray(users.id, unikatni));
  for (const radek of radky) {
    mapa.set(radek.id.toLowerCase(), {
      jmeno: radek.jmeno,
      prijmeni: radek.prijmeni,
      discordNick: radek.discordNick,
      email: radek.email,
      avatarUrl: verejnyAvatarUrl(radek.avatarUrl),
    });
  }
  return mapa;
}

function naApi(
  radek: {
    id: string;
    autorId: string | null;
    autorJmeno: string;
    text: string;
    createdAt: Date;
  },
  autor: ProfilProJmeno | null,
  prilohy: readonly ApiZpravaPriloha[] = [],
): ApiZprava | null {
  if (!(radek.createdAt instanceof Date) || Number.isNaN(radek.createdAt.getTime())) {
    return null;
  }
  return {
    id: radek.id,
    expeditionId: null,
    autorId: radek.autorId,
    authorName: slozAuthorName(autor, radek.autorJmeno),
    authorAvatarUrl: verejnyAvatarUrl(autor?.avatarUrl),
    channel: "soukrome",
    text: radek.text,
    prilohy: prilohy.map((priloha) => ({ ...priloha })),
    createdAt: radek.createdAt.toISOString(),
  };
}

/** Threads the signed-in user belongs to. Others are dropped. */
export async function nactiSoukromeKonverzace(
  db: Db,
  userId: string,
  precteni: Readonly<Record<string, string>>,
  ucetOd: string | null = null,
): Promise<ApiKonverzace[]> {
  const ja = userId.trim().toLowerCase();
  const vsechny = await nactiPrehledVlaken(
    db,
    {
      // Walks the index from one key to the next, so it reads one row per thread.
      // Built from the messages and not from `users`: a deleted partner's thread stays.
      vlakna: sql`(
        WITH RECURSIVE klice AS (
          (SELECT s.klic FROM soukrome_zpravy AS s ORDER BY s.klic LIMIT 1)
          UNION ALL
          SELECT (
            SELECT s.klic FROM soukrome_zpravy AS s WHERE s.klic > k.klic ORDER BY s.klic LIMIT 1
          )
          FROM klice AS k
          WHERE k.klic IS NOT NULL
        )
        SELECT klic, klic AS vazba
        FROM klice
        WHERE ${ja} IN (split_part(klic, ':', 2), split_part(klic, ':', 3))
      )`,
      tabulka: sql`soukrome_zpravy`,
      sloupec: sql`klic`,
    },
    { viewerId: ja, precteni, ucetOd },
  );
  const radky = vsechny.filter((radek) => jeUcastnikSoukromeho(radek.klic, ja));
  const partneri = radky
    .map((radek) => partnerSoukromeho(radek.klic, ja))
    .filter((id): id is string => id !== null);
  const profily = await nactiProfily(
    db,
    [...partneri, ...radky.map((radek) => radek.autorId ?? "")].filter((id) => id.length > 0),
  );
  const prilohy = await nactiMapuPriloh(
    db,
    "soukroma",
    radky.map((radek) => radek.id),
  );
  const skupiny: ApiKonverzace[] = [];
  for (const radek of radky) {
    const autor = radek.autorId === null ? null : (profily.get(radek.autorId.toLowerCase()) ?? null);
    const zprava = naApi(radek, autor, prilohy.get(radek.id) ?? []);
    if (zprava === null) continue;
    const partnerId = partnerSoukromeho(radek.klic, ja);
    const partner = partnerId === null ? null : (profily.get(partnerId) ?? null);
    skupiny.push({
      key: radek.klic,
      expeditionId: null,
      channel: "soukrome",
      partnerId,
      partnerJmeno: partner === null ? "Člen" : slozAuthorName(partner, ""),
      lastMessage: zprava,
      unreadCount: radek.neprectene,
    });
  }
  return skupiny;
}

/** Rows of one private thread as the viewer sees them. */
export async function soukromeNaApi(
  db: Db,
  radky: readonly SoukromaZprava[],
  userId: string,
): Promise<ApiZprava[]> {
  const [profily, prilohy] = await Promise.all([
    nactiProfily(
      db,
      radky.map((radek) => radek.autorId ?? "").filter((id) => id.length > 0),
    ),
    nactiMapuPriloh(db, "soukroma", radky.map((radek) => radek.id)),
  ]);
  const vysledek: ApiZprava[] = [];
  for (const radek of radky) {
    const autor = radek.autorId === null ? null : (profily.get(radek.autorId.toLowerCase()) ?? null);
    const zprava = naApi(radek, autor, prilohy.get(radek.id) ?? []);
    if (zprava !== null) vysledek.push(zprava);
  }
  // Deleted rows stay as tombstones; doplnStavZprav empties them and drops hidden ones.
  return await doplnStavZprav(db, "soukroma", vysledek, userId);
}

/** One page of a private thread. The caller checks the viewer belongs to it. */
export async function nactiVlaknoSoukrome(
  db: Db,
  klic: string,
  userId: string,
  stranka: StrankaDotaz,
): Promise<{ zpravy: ApiZprava[]; nextCursor: string | null }> {
  if (!jeUcastnikSoukromeho(klic, userId)) return { zpravy: [], nextCursor: null };
  const { radky, nextCursor } = await nactiStrankuZprav(
    db,
    soukromeZpravy,
    eq(soukromeZpravy.klic, klic),
    stranka,
  );
  return { zpravy: await soukromeNaApi(db, radky, userId), nextCursor };
}

export { jeUcastnikSoukromeho };
