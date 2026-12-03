import { ctiEnv } from "./prostredi";
import type {
  DiscordPosledniOdeslani,
  DruhDiscordZpravy,
  StavDiscordWebhooku,
} from "../../src/shared/api-types";
/**
 * server/src/discord.ts — Discord webhook (jen server).
 *
 * Embedy přes příchozí webhook Discordu: nová výprava, změna názvu,
 * termínu nebo srazu, zrušená výprava a oznámení (to skládá route).
 * Čisté funkce bez DB:
 * - `sestav*` — složí embed (titulek s odkazem, popis, barva, pole),
 *   vše ořezané a nikdy prázdné.
 * - `posliDiscordEmbed` — fire-and-forget POST s timeoutem; chyby se
 *   spolknou, aby nikdy neblokovaly request aplikace (funkce nikdy
 *   nevyhodí výjimku, jen se tiše vrátí).
 *
 * Tajemství: `DISCORD_WEBHOOK_URL` žije jen v serverovém env
 * (`.env.local`, nikdy do commitu, nikdy do prohlížečového bundlu).
 * Před odesláním prochází allowlistem prefixů — cizí host, http i
 * prázdná hodnota se odmítnou ještě před fetch (žádný request ven).
 */

export const DISCORD_FETCH_TIMEOUT_MS = 5_000;

/** Zelená značka nové výpravy. */
export const DISCORD_BARVA_NOVA_VYPRAVA = 0x22c55e;

const PREDPONY_WEBHOOKU: readonly string[] = [
  "https://discord.com/api/webhooks/",
  "https://discordapp.com/api/webhooks/",
];

const MAX_DELKA_TITULKU = 256;
const MAX_DELKA_POPISU = 4096;
const MAX_DELKA_POLE = 1024;

/** Pole embedu (Discord-ish tvar: jméno / hodnota / volitelně vedle sebe). */
export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

/** Minimální embed pro webhook (jen pole, která opravdu posíláme). */
export interface DiscordEmbed {
  title: string;
  description: string;
  color: number;
  fields: DiscordEmbedField[];
  /** Odkaz z titulku (celý titulek je pak klikací). */
  url?: string;
  /** ISO čas, Discord ho ukáže v patičce. */
  timestamp?: string;
  footer?: { text: string };
}

/** Jméno odesílatele ve zprávě, nezávisle na názvu webhooku v Discordu. */
export const DISCORD_JMENO_ODESILATELE = "ExApp";

/** Modrá značka oznámení. */
export const DISCORD_BARVA_OZNAMENI = 0x3b82f6;

/** Tyrkysová značka zprávy z kanálu Důležité. */
export const DISCORD_BARVA_DULEZITE = 0x14b8a6;

/** Fialová značka zkušební zprávy. */
export const DISCORD_BARVA_TEST = 0x8b5cf6;

/** Oranžová značka změny termínu, srazu nebo názvu. */
export const DISCORD_BARVA_ZMENA_VYPRAVY = 0xf59e0b;

/** Červená značka zrušené výpravy. */
export const DISCORD_BARVA_ZRUSENA_VYPRAVA = 0xef4444;

/** Vstup pro embed o nové výpravě (z řádku `expeditions`). */
export interface NovaVypravaProDiscord {
  nazev: string;
  datum: string;
  datumDo?: string | null;
  sraz: string;
  popis?: string;
  odkaz?: string;
  /** 0 = bez omezení; chybí-li, pole Míst se vynechá. */
  kapacitaCelkem?: number;
}

/** Pole výpravy, jehož změnu má smysl hlásit účastníkům. */
export interface ZmenaPoleVypravy {
  pole: "Název" | "Datum" | "Sraz";
  puvodne: string;
  nove: string;
}

/** Stav výpravy před a po úpravě, jen pole, která se hlásí. */
export interface VypravaProPorovnani {
  nazev: string;
  datum: string;
  datumDo: string | null;
  sraz: string;
}

const ISO_DEN = /^(\d{4})-(\d{2})-(\d{2})/;

/** "2026-10-18" → "18. 10. 2026". Jiný tvar vrátí ořezaný beze změny. */
export function formatujDatumProDiscord(datum: string): string {
  const cisty = datum.trim();
  const shoda = ISO_DEN.exec(cisty);
  if (shoda === null) return cisty;
  const [, rok, mesic, den] = shoda;
  return `${String(Number(den))}. ${String(Number(mesic))}. ${rok}`;
}

/** Jednodenní výprava → jedno datum, vícedenní → "od – do". */
export function formatujTerminProDiscord(
  datum: string,
  datumDo?: string | null,
): string {
  const od = formatujDatumProDiscord(datum);
  const doCisty = (datumDo ?? "").trim();
  if (doCisty.length === 0 || doCisty.slice(0, 10) === datum.trim().slice(0, 10)) {
    return od;
  }
  return `${od} – ${formatujDatumProDiscord(doCisty)}`;
}

/** Počet dní výpravy včetně krajních (jednodenní = 1). Neplatné vstupy = 1. */
export function pocetDniVypravy(datum: string, datumDo?: string | null): number {
  const od = Date.parse(`${datum.trim().slice(0, 10)}T00:00:00Z`);
  const doCisty = (datumDo ?? "").trim();
  if (Number.isNaN(od) || doCisty.length === 0) return 1;
  const konec = Date.parse(`${doCisty.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(konec) || konec < od) return 1;
  return Math.round((konec - od) / 86_400_000) + 1;
}

/** "2 dny", "5 dní". */
export function popisDni(pocet: number): string {
  if (pocet >= 2 && pocet <= 4) return `${String(pocet)} dny`;
  return `${String(pocet)} dní`;
}

/**
 * Veřejná adresa aplikace pro odkazy v embedu. Bere první https původ
 * z `CLIENT_URL` mimo localhost, jinak doménu Railway. Lokální vývoj bez
 * veřejné adresy vrací null a embed odkaz vynechá.
 */
export function vyberVerejnouAdresu(env: {
  clientUrl?: string | undefined;
  railwayPublicDomain?: string | undefined;
}): string | null {
  for (const kandidat of (env.clientUrl ?? "").split(",")) {
    const cisty = kandidat.trim();
    if (cisty.length === 0) continue;
    try {
      const url = new URL(cisty);
      if (url.protocol !== "https:") continue;
      if (url.hostname === "localhost" || url.hostname === "127.0.0.1") continue;
      return url.origin;
    } catch {
      continue;
    }
  }
  const railway = (env.railwayPublicDomain ?? "").trim();
  return railway.length > 0 ? `https://${railway}` : null;
}

/** Serverové env → veřejná adresa (viz `vyberVerejnouAdresu`). */
export function ctiVerejnouAdresuAplikace(): string | null {
  return vyberVerejnouAdresu({
    clientUrl: ctiEnv("CLIENT_URL"),
    railwayPublicDomain: ctiEnv("RAILWAY_PUBLIC_DOMAIN"),
  });
}

/** Odkaz na detail výpravy v aplikaci, bez veřejné adresy undefined. */
export function odkazNaVypravu(
  id: string,
  zaklad: string | null,
): string | undefined {
  if (zaklad === null || id.trim().length === 0) return undefined;
  return `${zaklad}/vypravy/${encodeURIComponent(id.trim())}`;
}

/**
 * Co se u výpravy změnilo z pohledu účastníka: název, termín, sraz.
 * Popis, trasa ani kapacita se nehlásí. Prázdné pole = nic k hlášení.
 */
export function rozdilVypravyProDiscord(
  pred: VypravaProPorovnani,
  po: VypravaProPorovnani,
): ZmenaPoleVypravy[] {
  const zmeny: ZmenaPoleVypravy[] = [];
  if (pred.nazev.trim() !== po.nazev.trim()) {
    zmeny.push({ pole: "Název", puvodne: pred.nazev.trim(), nove: po.nazev.trim() });
  }
  const terminPred = formatujTerminProDiscord(pred.datum, pred.datumDo);
  const terminPo = formatujTerminProDiscord(po.datum, po.datumDo);
  if (terminPred !== terminPo) {
    zmeny.push({ pole: "Datum", puvodne: terminPred, nove: terminPo });
  }
  if (pred.sraz.trim() !== po.sraz.trim()) {
    zmeny.push({ pole: "Sraz", puvodne: pred.sraz.trim(), nove: po.sraz.trim() });
  }
  return zmeny;
}

/**
 * Hlásit změnu nebo zrušení jen u výpravy, která ještě neproběhla:
 * úklid starých výprav nemá do kanálu nic posílat.
 */
export function maSmyslHlasitVypravu(
  vstup: { stav: string; datum: string; datumDo: string | null },
  dnes: string,
): boolean {
  if (vstup.stav === "proběhlá") return false;
  const konec =
    vstup.datumDo !== null && vstup.datumDo.trim().length > 0
      ? vstup.datumDo.slice(0, 10)
      : vstup.datum.slice(0, 10);
  return konec >= dnes;
}

/**
 * Allowlist webhook URL: jen https prefixy Discordu. Ořeže mezery;
 * vše ostatní (http, cizí host, holá doména, prázdné) → false.
 */
export function jePlatnyDiscordWebhookUrl(hodnota: string): boolean {
  const cista = hodnota.trim();
  if (cista.length === 0) return false;
  const maPredponu = PREDPONY_WEBHOOKU.some((predpona) =>
    cista.startsWith(predpona),
  );
  if (!maPredponu) return false;
  try {
    const rozbor = new URL(cista);
    return rozbor.protocol === "https:";
  } catch {
    return false;
  }
}

/** Serverové env (ořezané); chybí-li, vrací prázdný řetězec. */
export function ctiDiscordWebhookUrl(): string {
  return (ctiEnv("DISCORD_WEBHOOK_URL") ?? "").trim();
}

function orizni(text: string, max: number): string {
  const cisty = text.trim().replace(/\s+/g, " ");
  if (cisty.length <= max) return cisty;
  return cisty.slice(0, max).trimEnd();
}

function neprazdny(text: string, nahrada: string): string {
  const cisty = text.trim();
  return cisty.length > 0 ? cisty : nahrada;
}

function sOdkazem(embed: DiscordEmbed, odkaz: string | undefined): DiscordEmbed {
  const cisty = (odkaz ?? "").trim();
  return cisty.length > 0 ? { ...embed, url: cisty } : embed;
}

/**
 * Složí embed o nové výpravě. Vstupy ořeže; chybějící popis nahradí
 * pozvánkou (Discord nesmí dostat prázdné value). Odkaz je v titulku.
 */
export function sestavEmbedNovaVyprava(
  vstup: NovaVypravaProDiscord,
): DiscordEmbed {
  const nazev = neprazdny(vstup.nazev, "Nová výprava");
  const dni = pocetDniVypravy(vstup.datum, vstup.datumDo);
  const termin = formatujTerminProDiscord(vstup.datum, vstup.datumDo);
  const datum = neprazdny(dni > 1 ? `${termin} (${popisDni(dni)})` : termin, "—");
  const sraz = neprazdny(vstup.sraz, "—");
  const popisVstup = (vstup.popis ?? "").trim();
  const popis =
    popisVstup.length > 0
      ? orizni(popisVstup, MAX_DELKA_POPISU)
      : `Nová výprava „${nazev}“ — přihlas se v aplikaci.`;
  const fields: DiscordEmbedField[] = [
    { name: "Datum", value: orizni(datum, MAX_DELKA_POLE), inline: true },
    { name: "Sraz", value: orizni(sraz, MAX_DELKA_POLE), inline: true },
  ];
  if (vstup.kapacitaCelkem !== undefined) {
    fields.push({
      name: "Míst",
      value: vstup.kapacitaCelkem > 0 ? String(vstup.kapacitaCelkem) : "bez omezení",
      inline: true,
    });
  }
  return sOdkazem(
    {
      title: orizni(`Nová výprava: ${nazev}`, MAX_DELKA_TITULKU),
      description: popis,
      color: DISCORD_BARVA_NOVA_VYPRAVA,
      fields,
    },
    vstup.odkaz,
  );
}

/** Embed o změně názvu, termínu nebo srazu. Každá změna je jedno pole. */
export function sestavEmbedZmenaVypravy(vstup: {
  nazev: string;
  zmeny: readonly ZmenaPoleVypravy[];
  odkaz?: string;
}): DiscordEmbed {
  const nazev = neprazdny(vstup.nazev, "Výprava");
  const fields: DiscordEmbedField[] = vstup.zmeny.map((zmena) => ({
    name: zmena.pole,
    value: orizni(
      `~~${neprazdny(zmena.puvodne, "—")}~~ → **${neprazdny(zmena.nove, "—")}**`,
      MAX_DELKA_POLE,
    ),
  }));
  return sOdkazem(
    {
      title: orizni(`Změna výpravy: ${nazev}`, MAX_DELKA_TITULKU),
      description: "Zkontroluj, jestli ti nový plán pořád sedí.",
      color: DISCORD_BARVA_ZMENA_VYPRAVY,
      fields,
    },
    vstup.odkaz,
  );
}

/** Embed o zrušené výpravě (smazané před jejím koncem). */
export function sestavEmbedZrusenaVyprava(vstup: {
  nazev: string;
  datum: string;
  datumDo?: string | null;
}): DiscordEmbed {
  const nazev = neprazdny(vstup.nazev, "Výprava");
  const termin = neprazdny(formatujTerminProDiscord(vstup.datum, vstup.datumDo), "—");
  return {
    title: orizni(`Zrušená výprava: ${nazev}`, MAX_DELKA_TITULKU),
    description: `Výprava „${nazev}“ se nekoná.`,
    color: DISCORD_BARVA_ZRUSENA_VYPRAVA,
    fields: [{ name: "Datum", value: orizni(termin, MAX_DELKA_POLE), inline: true }],
  };
}

/** Ruční oznámení. Autor jde do patičky, aby bylo jasné, kdo ho poslal. */
export function sestavEmbedOznameni(vstup: {
  nazev: string;
  text: string;
  autor?: string;
}): DiscordEmbed {
  const autor = (vstup.autor ?? "").trim();
  return {
    title: orizni(`Oznámení: ${neprazdny(vstup.nazev, "Oznámení")}`, MAX_DELKA_TITULKU),
    description: neprazdny(vstup.text, "—").slice(0, MAX_DELKA_POPISU),
    color: DISCORD_BARVA_OZNAMENI,
    fields: [],
    ...(autor.length > 0 ? { footer: { text: `${DISCORD_JMENO_ODESILATELE} · ${autor}` } } : {}),
  };
}

/** Odkaz na chat v aplikaci, bez veřejné adresy undefined. */
export function odkazNaChat(zaklad: string | null): string | undefined {
  return zaklad === null ? undefined : `${zaklad}/chat`;
}

function popisPriloh(pocet: number): string {
  if (pocet === 1) return "1 příloha";
  if (pocet >= 2 && pocet <= 4) return `${pocet} přílohy`;
  return `${pocet} příloh`;
}

/** Zpráva z kanálu Důležité v chatu. Přílohy se jen spočítají, soubory nejdou ven. */
export function sestavEmbedDulezite(vstup: {
  text: string;
  autor?: string;
  pocetPriloh?: number;
  url?: string;
}): DiscordEmbed {
  const autor = (vstup.autor ?? "").trim();
  const pocet = vstup.pocetPriloh ?? 0;
  const text = vstup.text.trim();
  const popis =
    text.length > 0 ? text.slice(0, MAX_DELKA_POPISU) : pocet > 0 ? "Zpráva s přílohou." : "—";
  return sOdkazem(
    {
      title: "Důležité z chatu",
      description: popis,
      color: DISCORD_BARVA_DULEZITE,
      fields: pocet > 0 ? [{ name: "Přílohy", value: `${popisPriloh(pocet)} v aplikaci`, inline: true }] : [],
      ...(autor.length > 0 ? { footer: { text: `${DISCORD_JMENO_ODESILATELE} · ${autor}` } } : {}),
    },
    vstup.url,
  );
}

/** Zkušební zpráva z Nastavení. */
export function sestavEmbedTest(autor: string): DiscordEmbed {
  return {
    title: "Zkušební zpráva z ExApp",
    description: "Napojení na Discord funguje. Tuhle zprávu můžeš smazat.",
    color: DISCORD_BARVA_TEST,
    fields: [],
    footer: { text: `${DISCORD_JMENO_ODESILATELE} · ${neprazdny(autor, "admin")}` },
  };
}

/** Doplní patičku a čas, pokud je embed nemá. */
export function doplnPaticku(embed: DiscordEmbed, ted: Date = new Date()): DiscordEmbed {
  return {
    ...embed,
    footer: embed.footer ?? { text: DISCORD_JMENO_ODESILATELE },
    timestamp: embed.timestamp ?? ted.toISOString(),
  };
}

/** Tělo webhooku: jméno a ikona odesílatele plus jeden embed. */
export function sestavTeloWebhooku(
  embed: DiscordEmbed,
  verejnaAdresa: string | null,
): { username: string; avatar_url?: string; embeds: DiscordEmbed[] } {
  return {
    username: DISCORD_JMENO_ODESILATELE,
    ...(verejnaAdresa !== null ? { avatar_url: `${verejnaAdresa}/icons/icon-192.png` } : {}),
    embeds: [doplnPaticku(embed)],
  };
}

/** Stav webhooku pro Nastavení (bez URL). */
export function stavDiscordWebhooku(url: string = ctiDiscordWebhookUrl()): StavDiscordWebhooku {
  if (url.trim().length === 0) return "chybi";
  return jePlatnyDiscordWebhookUrl(url) ? "nastaveny" : "neplatny";
}

let posledni: DiscordPosledniOdeslani | null = null;

/** Poslední pokus o odeslání od startu procesu (po nasazení se vynuluje). */
export function posledniDiscordOdeslani(): DiscordPosledniOdeslani | null {
  return posledni;
}

export function zaznamenejDiscordOdeslani(druh: DruhDiscordZpravy, ok: boolean, ted: Date = new Date()): void {
  posledni = { kdy: ted.toISOString(), druh, ok };
}

export type VysledekDiscordOdeslani = "preskoceno" | "odeslano" | "selhalo";

/**
 * Pošle embed a řekne, jak to dopadlo. Bez platné URL nic neposílá.
 * Nikdy nevyhodí výjimku. Druhý parametr je jen pro testy.
 */
export async function odesliDiscordZpravu(
  embed: DiscordEmbed,
  webhookUrl?: string,
): Promise<VysledekDiscordOdeslani> {
  const cil = (webhookUrl ?? ctiDiscordWebhookUrl()).trim();
  if (!jePlatnyDiscordWebhookUrl(cil)) return "preskoceno";
  const rizeni = new AbortController();
  const casovac = setTimeout(() => rizeni.abort(), DISCORD_FETCH_TIMEOUT_MS);
  try {
    const odpoved = await fetch(cil, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sestavTeloWebhooku(embed, ctiVerejnouAdresuAplikace())),
      signal: rizeni.signal,
    });
    return odpoved.ok ? "odeslano" : "selhalo";
  } catch {
    return "selhalo";
  } finally {
    clearTimeout(casovac);
  }
}

/**
 * Pošle embed na webhook (fire-and-forget). Bez nastavené či neplatné URL
 * je to no-op (žádný fetch). Timeout hlídá AbortController; síťovou chybu
 * i odmítnutí Discordu spolkne — volající request tím nikdy nepadne.
 * Druhý parametr je jen pro testy; produkce čte serverové env.
 */
export async function posliDiscordEmbed(
  embed: DiscordEmbed,
  webhookUrl?: string,
): Promise<void> {
  await odesliDiscordZpravu(embed, webhookUrl);
}
