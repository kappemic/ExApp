/**
 * server/src/diskuze.ts — mapování vláken diskuze + rate-limit POST.
 *
 * `toApiZprava` je fail-safe jako u schůzek/fotek: nevalidní DB řádek
 * → null (volající ho přeskočí). Text se vrací RAW (trimnutý, bez
 * escapování) — escapuje se až při renderu v klientovi
 * (`escapujHtml` v src/lib/diskuze-api.ts), aby XSS payload zůstal
 * v DB čitelný, ale v DOM se vykreslil jako text.
 * Rate-limit POST je 10/min na účet (in-memory, jeden proces — pro více
 * instancí by musel do sdíleného store; viz security-and-hardening).
 */

import type { Request } from "express";
import { inArray, sql } from "drizzle-orm";
import { users } from "../../drizzle/schema/users";
import type { Zprava } from "../../drizzle/schema/zpravy";
import type { Db } from "./db";
import { nactiPrehledVlaken } from "./prehled-vlaken";
import { nactiMapuPriloh } from "./zprava-prilohy";
import type {
  ApiKonverzace,
  ApiZprava,
  ApiZpravaPriloha,
  KanalDiskuze,
} from "../../src/shared/api-types";

/**
 * Fallback jména, když autor odešel a snapshot chybí.
 * Česky, bez PII (žádný e-mail ani nick se negeneruje).
 */
export const BYVALY_CLEN = "Bývalý člen" as const;

/** Vstup pro složení jména z JOINu `users` (vše raw z DB). */
export interface ProfilProJmeno {
  jmeno: string;
  prijmeni: string;
  discordNick: string | null;
  email: string;
  /** Živý avatar z `users.avatar_url`. Chybí = bez fotky. */
  avatarUrl?: string | null;
}

/** Jen veřejná https URL. Cokoli jiného (prázdné, http, data) → null. */
export function verejnyAvatarUrl(hodnota: string | null | undefined): string | null {
  if (typeof hodnota !== "string") return null;
  const cisty = hodnota.trim();
  return cisty.startsWith("https://") ? cisty : null;
}

/** Vstup pro guard zápisu (3D trio čtené čerstvě z DB, nikdy z tokenu). */
export interface ProfilProPravo {
  funkce: "vedeni" | "rada" | null;
  isAdmin: boolean;
}

/** Collapse whitespace (`Jan  Novák` → `Jan Novák`), trim. */
function uklidJmeno(hodnota: string): string {
  return hodnota.trim().replace(/\s+/g, " ");
}

/**
 * Živé zobrazované jméno z JOINu `users`:
 * `jmeno + prijmeni`, fallback `discordNick`, pak `email`.
 * Prázdné vstupy → "" (volající rozhodne o `Bývalý člen`).
 */
export function slozZobrazovaneJmeno(profil: ProfilProJmeno): string {
  const cele = uklidJmeno(`${profil.jmeno} ${profil.prijmeni}`);
  if (cele.length > 0) return cele;
  const nick: string = typeof profil.discordNick === "string" ? profil.discordNick.trim() : "";
  if (nick.length > 0) return nick;
  return "Člen";
}

/**
 * `authorName` pro `ApiZprava` (Step 2, bez extra fetch z klienta).
 * Živý JOIN má přednost; `SET NULL` (profil null) drží snapshot
 * `autor_jmeno`; bez snapshotu → `Bývalý člen`.
 */
export function slozAuthorName(
  profil: ProfilProJmeno | null,
  snapshotJmeno: string,
): string {
  if (profil !== null) {
    const zive = slozZobrazovaneJmeno(profil);
    if (zive.length > 0) return zive;
  }
  const otisk: string = snapshotJmeno.trim().replace(/\s+/g, " ");
  return otisk.length > 0 ? otisk : BYVALY_CLEN;
}

/**
 * Guard zápisu podle kanálu (Step 2, hranice API ho volá před insertem).
 * `dulezite` jen vedení/rada/admin; `general` i `expedice` každý přihlášený
 * (přihlášení hlídá `vyzadujPrihlaseni`, tady jen kanálová nadstavba).
 */
export function smiPsatKanal(
  profil: ProfilProPravo,
  channel: KanalDiskuze,
): boolean {
  if (channel === "dulezite") {
    return profil.isAdmin || profil.funkce === "vedeni" || profil.funkce === "rada";
  }
  return true;
}

/** Klíč konverzace pro řádek (`dulezite`|`general`|`expedice:<slug>`). */
export function klicKonverzaceProRadek(
  channel: KanalDiskuze,
  expeditionId: string | null,
): string {
  if (channel === "expedice") return `expedice:${expeditionId ?? ""}`;
  return channel;
}

/**
 * A message is unread when it is newer than the last read mark.
 * With no mark, everything counts — except messages at or before the
 * account was created (`ucetOd`). Those were never "new" for this user.
 */
export function jeZpravaNeprectena(
  createdAt: string,
  lastReadAt: string | null | undefined,
  ucetOd: string | null | undefined = null,
  autorId: string | null | undefined = null,
  viewerId: string | null | undefined = null,
): boolean {
  if (
    viewerId !== undefined &&
    viewerId !== null &&
    viewerId.length > 0 &&
    autorId !== undefined &&
    autorId !== null &&
    autorId.toLowerCase() === viewerId.toLowerCase()
  ) {
    return false;
  }
  if (ucetOd !== undefined && ucetOd !== null && createdAt <= ucetOd) return false;
  if (lastReadAt === undefined || lastReadAt === null) return true;
  return createdAt > lastReadAt;
}

/**
 * Last message and unread count per channel, without loading the thread.
 * Same rules as `jeZpravaNeprectena`.
 */
export async function nactiPrehledZprav(
  db: Db,
  viewerId: string | null,
  precteni: Readonly<Record<string, string>>,
  ucetOd: string | null,
): Promise<ApiKonverzace[]> {
  const ctenar = { viewerId, precteni, ucetOd };
  const [vypravy, kanaly] = await Promise.all([
    nactiPrehledVlaken(
      db,
      {
        vlakna: sql`(SELECT 'expedice:' || id AS klic, id AS vazba FROM expeditions)`,
        tabulka: sql`zpravy`,
        sloupec: sql`expedice_id`,
      },
      ctenar,
    ),
    nactiPrehledVlaken(
      db,
      {
        vlakna: sql`(SELECT kanal AS klic, kanal AS vazba FROM (VALUES ('dulezite'), ('general')) AS k(kanal))`,
        tabulka: sql`zpravy`,
        sloupec: sql`kanal`,
      },
      ctenar,
    ),
  ]);
  const radky = [
    ...vypravy.map((radek) => ({
      ...radek,
      expediceId: radek.klic.slice("expedice:".length),
      kanal: "expedice",
    })),
    ...kanaly.map((radek) => ({ ...radek, expediceId: null, kanal: radek.klic })),
  ];
  const autori = [...new Set(radky.flatMap((radek) => (radek.autorId === null ? [] : [radek.autorId])))];
  const jmena = new Map<string, ProfilProJmeno>();
  if (autori.length > 0) {
    const profily = await db
      .select({
        id: users.id,
        jmeno: users.jmeno,
        prijmeni: users.prijmeni,
        discordNick: users.discordNick,
        email: users.email,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(inArray(users.id, autori));
    for (const profil of profily) {
      jmena.set(profil.id, {
        jmeno: profil.jmeno,
        prijmeni: profil.prijmeni,
        discordNick: profil.discordNick,
        email: profil.email,
        avatarUrl: profil.avatarUrl,
      });
    }
  }
  const prilohy = await nactiMapuPriloh(
    db,
    "zprava",
    radky.map((radek) => radek.id),
  );
  const konverzace: ApiKonverzace[] = [];
  for (const radek of radky) {
    const api = toApiZprava(
      {
        id: radek.id,
        expediceId: radek.expediceId,
        kanal: radek.kanal,
        autorId: radek.autorId,
        autorJmeno: radek.autorJmeno,
        text: radek.text,
        createdAt: radek.createdAt,
        smazanoAt: null,
        odpovedNaId: null,
        upravenoAt: null,
      },
      radek.autorId === null ? null : (jmena.get(radek.autorId) ?? null),
      prilohy.get(radek.id) ?? [],
    );
    if (api === null) continue;
    konverzace.push({
      key: radek.klic,
      expeditionId: api.expeditionId,
      channel: api.channel,
      lastMessage: api,
      unreadCount: radek.neprectene,
    });
  }
  return konverzace;
}

/** DB řádek `zpravy` + JOIN `users` → veřejná `ApiZprava`; nevalidní → null. */
export function toApiZprava(
  radek: Zprava,
  autor: ProfilProJmeno | null = null,
  prilohy: readonly ApiZpravaPriloha[] = [],
): ApiZprava | null {
  if (typeof radek.id !== "string" || radek.id.length === 0) return null;
  const surovyKanal: unknown = (radek as { kanal?: unknown }).kanal;
  const channel: KanalDiskuze =
    surovyKanal === undefined
      ? "expedice"
      : surovyKanal === "expedice" ||
          surovyKanal === "dulezite" ||
          surovyKanal === "general"
        ? surovyKanal
        : (null as unknown as KanalDiskuze);
  if (channel === (null as unknown as KanalDiskuze)) return null;
  const expediceId: unknown = radek.expediceId;
  if (typeof expediceId !== "string" && expediceId !== null) return null;
  if (typeof expediceId === "string" && expediceId.length === 0) return null;
  // Vazba kanál ↔ expedice (kopie DB CHECK zpravy_kanal_expedice_check).
  if (channel === "expedice" && expediceId === null) return null;
  if (channel !== "expedice" && expediceId !== null) return null;
  if (
    radek.autorId !== null &&
    radek.autorId !== undefined &&
    typeof radek.autorId !== "string"
  ) {
    return null;
  }
  if (typeof radek.text !== "string") return null;
  if (!(radek.createdAt instanceof Date) || Number.isNaN(radek.createdAt.getTime())) {
    return null;
  }
  const surovySnapshot: unknown = (radek as { autorJmeno?: unknown }).autorJmeno;
  const snapshot: string = typeof surovySnapshot === "string" ? surovySnapshot : "";
  return {
    id: radek.id,
    expeditionId: (expediceId as string | null) ?? null,
    autorId: radek.autorId ?? null,
    authorName: slozAuthorName(autor, snapshot),
    authorAvatarUrl: verejnyAvatarUrl(autor?.avatarUrl),
    channel,
    text: radek.text,
    prilohy: prilohy.map((priloha) => ({ ...priloha })),
    createdAt: radek.createdAt.toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Rate-limit POST /api/expeditions/:id/zpravy — 10/min na účet.         */
/* In-memory okno (jeden proces). Čisté funkce s injektovaným časem      */
/* kvůli jednotkovým testům bez čekání.                                  */
/* ------------------------------------------------------------------ */

export const DISKUZE_LIMIT_ZA_MINUTU = 10;
export const DISKUZE_OKNO_MS = 60_000;

const odeslaneZaUcet = new Map<string, number[]>();

/** Vymaže in-memory čítače (testy + dlouhý běh bez leaků). */
export function resetDiskuzeLimitu(): void {
  odeslaneZaUcet.clear();
}

/**
 * True = zpráva smí projít (a čas se zapíše); false = limit vyčerpán.
 * Starší záznamy než okno se při každém volání promažou.
 * Klíčem je účet, ne IP: na výpravě nebo ve škole sdílí jednu adresu celý klub.
 */
export function smiPoslatZpravu(ucetId: string, ted: number = Date.now()): boolean {
  const klic = ucetId.toLowerCase();
  const minule = odeslaneZaUcet.get(klic) ?? [];
  const cerstve = minule.filter((cas) => ted - cas <= DISKUZE_OKNO_MS);
  if (cerstve.length >= DISKUZE_LIMIT_ZA_MINUTU) {
    odeslaneZaUcet.set(klic, cerstve);
    return false;
  }
  cerstve.push(ted);
  odeslaneZaUcet.set(klic, cerstve);
  return true;
}

/**
 * Client IP for rate limits. Express `trust proxy` already resolved `req.ip`.
 * The raw X-Forwarded-For header is not read, so a caller cannot pick the bucket.
 */
export function ctiIpZRequestu(req: Request): string {
  if (typeof req.ip === "string" && req.ip.trim().length > 0) return req.ip.trim();
  return "neznama";
}

/* ------------------------------------------------------------------ */
/* Step 1 — unread meta (HANDOFF §10, kontrakt §18).                      */
/* Čisté funkce bez DB — pravidla pro badge tečky:                       */
/* - latest = MAX(created_at) viditelných zpráv (null = prázdné vlákno). */
/* - unread = latest !== null && (lastRead === null || latest > lastRead)*/
/* - anonym (bez session) se nepersonalizuje: unread vždy false.         */
/* Porovnání ISO řetězců je bezpečné — server je razí v UTC (`toISOString`).*/
/* ------------------------------------------------------------------ */

/**
 * True = ve vlákně je pro uživatele něco nového.
 * Prázdné vlákno (latest null) nikdy nesvítí; rovnost časů = přečteno
 * (POST read razí čas až po MAX zprávy, vlastní zpráva tečku zhasne).
 */
export function jeVlaknoNeprectene(
  latestMessageAt: string | null,
  lastReadAt: string | null,
  ucetOd: string | null = null,
): boolean {
  if (latestMessageAt === null) return false;
  return jeZpravaNeprectena(latestMessageAt, lastReadAt, ucetOd);
}

/** Anonymní meta — lastReadAt null, unread vždy false (bez personalizace). */
export function anonymniDiskuzeMeta(latestMessageAt: string | null): {
  latestMessageAt: string | null;
  lastReadAt: null;
  unread: false;
} {
  return { latestMessageAt, lastReadAt: null, unread: false };
}
