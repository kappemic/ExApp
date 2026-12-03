/**
 * Client for Discord settings (admin), the test message and announcements.
 * Never throws; returns `{ ok: false, chyba }` with a Czech message.
 */
import { apiBase } from "./api-base";
import { chybaZApiTela, chybyPoliZTela, ctiJsonTelo } from "./api-odpoved";
import {
  DISCORD_NASTAVENI_PATH,
  DISCORD_TEST_PATH,
  OZNAMENI_PATH,
  jeDiscordNastaveniOdpoved,
  jeVytvoritOznameniOdpoved,
  type DiscordNastaveniResponse,
  type DruhDiscordZpravy,
  type StavDiscordWebhooku,
  type UpravitDiscordNastaveniRequest,
  type VytvoritOznameniRequest,
  type VytvoritOznameniResponse,
} from "../shared/api-types";

export type DiscordVysledek<T> =
  | { ok: true; data: T }
  | { ok: false; chyba: string; chybyPoli?: Record<string, string> };

const BEZ_PRIPOJENI = "Bez připojení to nejde. Zkus to později.";

async function zavolej<T>(
  cesta: string,
  init: RequestInit,
  ocekavanyStatus: number,
  jeData: (telo: unknown) => telo is T,
): Promise<DiscordVysledek<T>> {
  const zaklad = apiBase();
  if (zaklad.length === 0) return { ok: false, chyba: BEZ_PRIPOJENI };
  try {
    const odpoved = await fetch(`${zaklad}${cesta}`, {
      ...init,
      credentials: "include",
      headers: { Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}) },
    });
    const telo = await ctiJsonTelo(odpoved);
    if (odpoved.status === ocekavanyStatus && jeData(telo)) return { ok: true, data: telo };
    const chyba = chybaZApiTela(telo);
    const chybyPoli = chybyPoliZTela(telo);
    return chybyPoli === undefined ? { ok: false, chyba: chyba.chyba } : { ok: false, chyba: chyba.chyba, chybyPoli };
  } catch {
    return { ok: false, chyba: BEZ_PRIPOJENI };
  }
}

function jeOk(telo: unknown): telo is { ok: true } {
  return typeof telo === "object" && telo !== null && (telo as { ok?: unknown }).ok === true;
}

export function nactiDiscordNastaveni(): Promise<DiscordVysledek<DiscordNastaveniResponse>> {
  return zavolej(DISCORD_NASTAVENI_PATH, { method: "GET" }, 200, jeDiscordNastaveniOdpoved);
}

export function ulozDiscordNastaveni(
  zmena: UpravitDiscordNastaveniRequest,
): Promise<DiscordVysledek<DiscordNastaveniResponse>> {
  return zavolej(DISCORD_NASTAVENI_PATH, { method: "PATCH", body: JSON.stringify(zmena) }, 200, jeDiscordNastaveniOdpoved);
}

export function posliZkusebniZpravu(): Promise<DiscordVysledek<{ ok: true }>> {
  return zavolej(DISCORD_TEST_PATH, { method: "POST" }, 200, jeOk);
}

export function posliOznameni(vstup: VytvoritOznameniRequest): Promise<DiscordVysledek<VytvoritOznameniResponse>> {
  return zavolej(OZNAMENI_PATH, { method: "POST", body: JSON.stringify(vstup) }, 201, jeVytvoritOznameniOdpoved);
}

const NAZVY_DRUHU: Record<DruhDiscordZpravy, string> = {
  novaVyprava: "nová výprava",
  zmenaVypravy: "změna výpravy",
  zrusenaVyprava: "zrušená výprava",
  oznameni: "oznámení",
  dulezite: "důležité z chatu",
  test: "zkušební zpráva",
};

/** Krátký stav napojení pro Nastavení. */
export function popisStavuDiscordu(
  webhook: StavDiscordWebhooku,
  posledni: DiscordNastaveniResponse["posledniOdeslani"],
  ted: Date = new Date(),
): { text: string; ton: "ok" | "varovani" | "chyba" } {
  if (webhook === "chybi") return { text: "Na serveru chybí webhook, nic se neposílá.", ton: "varovani" };
  if (webhook === "neplatny") return { text: "Webhook na serveru má špatný tvar, nic se neposílá.", ton: "chyba" };
  if (posledni === null) return { text: "Napojeno. Od posledního nasazení se nic neposílalo.", ton: "ok" };
  const kdy = new Date(posledni.kdy);
  const dnes = kdy.toDateString() === ted.toDateString();
  const cas = kdy.toLocaleTimeString("cs-CZ", { hour: "numeric", minute: "2-digit" });
  const datum = dnes ? `dnes v ${cas}` : `${kdy.toLocaleDateString("cs-CZ", { day: "numeric", month: "numeric" })} v ${cas}`;
  const druh = NAZVY_DRUHU[posledni.druh];
  return posledni.ok
    ? { text: `Napojeno. Naposledy odešla zpráva „${druh}“, ${datum}.`, ton: "ok" }
    : { text: `Poslední zprávu (${druh}, ${datum}) Discord nepřijal.`, ton: "chyba" };
}
