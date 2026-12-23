/**
 * Message actions shared by the chat page and the expedition thread:
 * which actions a message offers, local thread updates, forwarding.
 * Components only render and call these.
 */
import type { ApiCitace, ApiKonverzace, ApiZprava, DruhZpravy, KanalDiskuze } from "../shared/api-types";
import { smiSmazatZpravu, smiUpravitZpravu } from "../shared/mazani-zprav";
import { klicSoukromehoChatu, partnerSoukromeho } from "../shared/soukromy-klic";
import { VALIDACE } from "../shared/api-types";
import { zkratSeZminkami } from "../shared/zminky";
import {
  posliGlobalZpravu,
  posliSkupinaZpravu,
  posliSoukromouZpravu,
  posliZpravu,
  type DiskuzeVysledek,
} from "./diskuze-api";
import { idZeKliceSkupiny } from "./skupiny-pristup";
import { urlPrilohyZpravy } from "./prilohy-zpravy";
import type { PosliZpravuResponse } from "../shared/api-types";
import type { NovaAnketa } from "../shared/api-typy/anketa";
import type { NazevIkony } from "../components/Ikona";

export type AkceZpravy =
  | "odpovedet"
  | "kopirovat"
  | "preposlat"
  | "videli"
  | "upravit"
  | "napsat"
  | "smazatUMe"
  | "smazatUVsech";

export interface PolozkaAkce {
  akce: AkceZpravy;
  popisek: string;
  ikona: NazevIkony;
  nebezpecna?: boolean;
}

export function druhZKanalu(channel: KanalDiskuze): DruhZpravy {
  if (channel === "soukrome") return "soukroma";
  if (channel === "skupina") return "skupina";
  return "zprava";
}

export interface KontextAkci {
  currentUserId: string | null;
  jeAdmin: boolean;
  /** Rada, vedení or admin: own messages without the time window. */
  bezLimitu: boolean;
  /** The thread accepts new messages from this account (reply, forward target). */
  smiPsat: boolean;
  /** Private chat: no "Napsat autorovi" (this same thread) and no list of readers. */
  jeSoukrome: boolean;
  ted: Date;
}

/**
 * Actions for one message (or a burst of photo messages from one author,
 * passed as `cile`). Order follows how often people use them.
 */
export function akceProZpravu(cile: readonly ApiZprava[], kontext: KontextAkci): PolozkaAkce[] {
  const hlavni = cile[0];
  if (hlavni === undefined || hlavni.id.startsWith("optimistic-")) return [];
  const prihlasen = kontext.currentUserId !== null;
  if (!prihlasen) return [];
  if (hlavni.smazana === true) {
    return [{ akce: "smazatUMe", popisek: "Smazat u mě", ikona: "trash-2", nebezpecna: true }];
  }
  const jeMoje = hlavni.autorId !== null && hlavni.autorId === kontext.currentUserId;
  const polozky: PolozkaAkce[] = [];
  if (kontext.smiPsat) polozky.push({ akce: "odpovedet", popisek: "Odpovědět", ikona: "reply" });
  if (cile.some((zprava) => zprava.text.trim().length > 0)) {
    polozky.push({ akce: "kopirovat", popisek: "Kopírovat text", ikona: "copy" });
  }
  polozky.push({ akce: "preposlat", popisek: "Přeposlat", ikona: "forward" });
  if (jeMoje && !kontext.jeSoukrome) polozky.push({ akce: "videli", popisek: "Kdo to viděl", ikona: "check-check" });
  if (
    cile.length === 1 &&
    hlavni.text.trim().length > 0 &&
    (hlavni.anketa ?? null) === null &&
    smiUpravitZpravu({ jeAutor: jeMoje, bezLimitu: kontext.bezLimitu, createdAt: hlavni.createdAt, ted: kontext.ted })
  ) {
    polozky.push({ akce: "upravit", popisek: "Upravit", ikona: "pencil" });
  }
  if (!jeMoje && hlavni.autorId !== null && !kontext.jeSoukrome) {
    polozky.push({ akce: "napsat", popisek: "Napsat autorovi", ikona: "message-circle" });
  }
  polozky.push({ akce: "smazatUMe", popisek: "Smazat u mě", ikona: "eye-off", nebezpecna: true });
  const smiUVsech = cile.every((zprava) =>
    smiSmazatZpravu({
      jeAdmin: kontext.jeAdmin,
      jeAutor: zprava.autorId !== null && zprava.autorId === kontext.currentUserId,
      bezLimitu: kontext.bezLimitu,
      createdAt: zprava.createdAt,
      ted: kontext.ted,
    }),
  );
  if (smiUVsech) polozky.push({ akce: "smazatUVsech", popisek: "Smazat u všech", ikona: "trash-2", nebezpecna: true });
  return polozky;
}

/** Local tombstone after "delete for everyone". */
export function naSmazanou(zprava: ApiZprava): ApiZprava {
  return { ...zprava, text: "", prilohy: [], smazana: true, upravenoAt: null, odpovedNa: null, anketa: null };
}

export function nahradZpravy(
  zpravy: readonly ApiZprava[],
  ids: ReadonlySet<string>,
  zmena: (zprava: ApiZprava) => ApiZprava,
): ApiZprava[] {
  return zpravy.map((zprava) => (ids.has(zprava.id) ? zmena(zprava) : zprava));
}

/** Quote shown on an optimistic reply before the server answers. */
export function citaceZeZpravy(zprava: ApiZprava): ApiCitace {
  const cisty = zprava.text.replace(/\s+/g, " ").trim();
  return {
    id: zprava.id,
    authorName: zprava.authorName,
    text: cisty.length === 0 ? "Příloha" : zkratSeZminkami(cisty),
    smazana: zprava.smazana === true,
  };
}

export function textKeKopirovani(cile: readonly ApiZprava[]): string {
  return cile
    .map((zprava) =>
      [zprava.text.trim(), ...(zprava.anketa?.moznosti ?? []).map((moznost) => `• ${moznost.text}`)].join("\n"),
    )
    .filter((text) => text.length > 0)
    .join("\n\n");
}

/** Link to the private chat with the author (or null for self / unknown). */
export function odkazNaSoukromyChat(currentUserId: string | null, autorId: string | null): string | null {
  if (currentUserId === null || autorId === null) return null;
  const klic = klicSoukromehoChatu(currentUserId, autorId);
  return klic === null ? null : `/chat?konverzace=${encodeURIComponent(klic)}`;
}

/** Forwarded text: a short source line, cut to the server limit. */
export function textPreposlani(zprava: ApiZprava, cile: readonly ApiZprava[]): string {
  const telo = textKeKopirovani(cile);
  const hlavicka = `Přeposláno od ${zprava.authorName}`;
  const cele = telo.length > 0 ? `${hlavicka}:\n${telo}` : hlavicka;
  const znaky = Array.from(cele);
  if (znaky.length <= VALIDACE.zpravaTextMaxDelka) return cele;
  return `${znaky.slice(0, VALIDACE.zpravaTextMaxDelka - 1).join("")}…`;
}

/** Downloads the attachments again so they can be sent to another thread. */
export async function prilohyJakoSoubory(cile: readonly ApiZprava[]): Promise<File[] | null> {
  const soubory: File[] = [];
  try {
    for (const zprava of cile) {
      for (const priloha of zprava.prilohy) {
        const odpoved = await fetch(urlPrilohyZpravy(priloha.id), { credentials: "include" });
        if (!odpoved.ok) return null;
        const blob = await odpoved.blob();
        soubory.push(new File([blob], priloha.nazev, { type: priloha.contentType }));
      }
    }
  } catch {
    return null;
  }
  return soubory.slice(0, VALIDACE.prilohyMaxPocet);
}

/** Sends a message to any conversation (forward, and the chat page composer). */
export function odesliDoKonverzace(
  konverzace: ApiKonverzace,
  currentUserId: string | null,
  text: string,
  soubory: readonly File[],
  odpovedNaId?: string,
  anketa?: NovaAnketa,
): Promise<DiskuzeVysledek<PosliZpravuResponse>> {
  if (konverzace.channel === "skupina") {
    const idSkupiny = idZeKliceSkupiny(konverzace.key);
    if (idSkupiny === null) return Promise.resolve({ ok: false, chyba: "Zprávu se nepodařilo odeslat." });
    return posliSkupinaZpravu(idSkupiny, text, soubory, odpovedNaId, anketa);
  }
  if (konverzace.channel === "soukrome") {
    const partnerId =
      konverzace.partnerId ?? (currentUserId === null ? null : partnerSoukromeho(konverzace.key, currentUserId));
    if (partnerId === null) {
      return Promise.resolve({ ok: false, chyba: "Soukromou zprávu se nepodařilo odeslat." });
    }
    return posliSoukromouZpravu(partnerId, text, soubory, odpovedNaId, anketa);
  }
  if (konverzace.channel === "general" || konverzace.channel === "dulezite") {
    return posliGlobalZpravu(konverzace.channel, text, soubory, odpovedNaId, anketa);
  }
  if (konverzace.expeditionId !== null) return posliZpravu(konverzace.expeditionId, text, soubory, odpovedNaId, anketa);
  return Promise.resolve({ ok: false, chyba: "Zprávu se nepodařilo odeslat." });
}
