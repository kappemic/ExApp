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
 * - `sestav*` — složí embed, vše ořezané a nikdy prázdné. Pořadí je
 *   všude stejné: malý řádek s druhem zprávy, titulek s výpravou nebo
 *   člověkem (s odkazem), pod ním nejdřív to podstatné a pak zbytek.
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
const MAX_DELKA_RADKU = 1024;

/** Minimální embed pro webhook (jen pole, která opravdu posíláme). */
export interface DiscordEmbed {
  title: string;
  description: string;
  color: number;
  /** Malý řádek nad titulkem: druh zprávy. */
  author?: { name: string };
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
  /** Jméno organizátora; chybí-li, řádek Pořádá se vynechá. */
  porada?: string;
  popis?: string;
  odkaz?: string;
  /** 0 = bez omezení; chybí-li, řádek Míst se vynechá. */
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

/**
 * Termín nové výpravy slovy odkud dokud: "8. 1. 2027", nebo
 * "od 8. 1. do 10. 1. 2027". Rok u začátku jen když se liší.
 */
export function popisTerminuVypravy(datum: string, datumDo?: string | null): string {
  const dni = pocetDniVypravy(datum, datumDo);
  const od = formatujDatumProDiscord(datum);
  if (dni <= 1) return od;
  const konec = formatujDatumProDiscord(datumDo ?? "");
  const rok = konec.slice(-5);
  const zacatek = od.endsWith(rok) ? od.slice(0, -rok.length) : od;
  return `od ${zacatek} do ${konec}`;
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
 * Složí embed o nové výpravě: odkdy dokdy, kdo pořádá a místa, až pod nimi popis.
 * Sraz tu není, je v detailu za odkazem.
 * Dlouhý popis tak nikdy neodsune to, podle čeho se lidé rozhodují.
 */
export function sestavEmbedNovaVyprava(
  vstup: NovaVypravaProDiscord,
): DiscordEmbed {
  const termin = neprazdny(popisTerminuVypravy(vstup.datum, vstup.datumDo), "—");
  const radky = [`**${orizni(`${termin.charAt(0).toUpperCase()}${termin.slice(1)}`, MAX_DELKA_RADKU)}**`];
  const porada = (vstup.porada ?? "").trim();
  if (porada.length > 0) radky.push(`Pořádá: ${orizni(porada, MAX_DELKA_RADKU)}`);
  if (vstup.kapacitaCelkem !== undefined) {
    radky.push(`Míst: ${vstup.kapacitaCelkem > 0 ? String(vstup.kapacitaCelkem) : "bez omezení"}`);
  }
  const popis = neprazdny(vstup.popis ?? "", "Přihlas se v aplikaci.");
  const zaklad = `${radky.join("\n")}\n\n`;
  return sOdkazem(
    {
      author: { name: "Nová výprava" },
      title: orizni(neprazdny(vstup.nazev, "Výprava"), MAX_DELKA_TITULKU),
      description: `${zaklad}${orizni(popis, MAX_DELKA_POPISU - zaklad.length)}`,
      color: DISCORD_BARVA_NOVA_VYPRAVA,
    },
    vstup.odkaz,
  );
}

/** Embed o změně názvu, termínu nebo srazu. Každá změna je jeden řádek. */
export function sestavEmbedZmenaVypravy(vstup: {
  nazev: string;
  zmeny: readonly ZmenaPoleVypravy[];
  odkaz?: string;
}): DiscordEmbed {
  const radky = vstup.zmeny.map((zmena) =>
    orizni(
      `${zmena.pole}: ~~${neprazdny(zmena.puvodne, "—")}~~ → **${neprazdny(zmena.nove, "—")}**`,
      MAX_DELKA_RADKU,
    ),
  );
  return sOdkazem(
    {
      author: { name: "Změna výpravy" },
      title: orizni(neprazdny(vstup.nazev, "Výprava"), MAX_DELKA_TITULKU),
      description: neprazdny(radky.join("\n"), "Podívej se na detail výpravy."),
      color: DISCORD_BARVA_ZMENA_VYPRAVY,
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
  const termin = formatujTerminProDiscord(vstup.datum, vstup.datumDo);
  return {
    author: { name: "Zrušená výprava" },
    title: orizni(neprazdny(vstup.nazev, "Výprava"), MAX_DELKA_TITULKU),
    description: termin.length > 0 ? `**${termin}** se nekoná.` : "Výprava se nekoná.",
    color: DISCORD_BARVA_ZRUSENA_VYPRAVA,
  };
}

/** Ruční oznámení. Autor je v malém řádku nahoře, aby bylo jasné, kdo ho poslal. */
export function sestavEmbedOznameni(vstup: {
  nazev: string;
  text: string;
  autor?: string;
}): DiscordEmbed {
  const autor = (vstup.autor ?? "").trim();
  return {
    author: { name: orizni(autor.length > 0 ? `Oznámení · ${autor}` : "Oznámení", MAX_DELKA_TITULKU) },
    title: orizni(neprazdny(vstup.nazev, "Oznámení"), MAX_DELKA_TITULKU),
    description: neprazdny(vstup.text, "—").slice(0, MAX_DELKA_POPISU),
    color: DISCORD_BARVA_OZNAMENI,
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

/**
 * Zpráva z kanálu Důležité v chatu, v titulku je člověk jako u oznámení v telefonu.
 * Přílohy se jen spočítají, soubory nejdou ven.
 */
export function sestavEmbedDulezite(vstup: {
  text: string;
  autor?: string;
  pocetPriloh?: number;
  url?: string;
}): DiscordEmbed {
  const autor = (vstup.autor ?? "").trim();
  const pocet = vstup.pocetPriloh ?? 0;
  const prilohy = pocet > 0 ? `📎 ${popisPriloh(pocet)} v aplikaci` : "";
  const text = vstup.text.trim().slice(0, MAX_DELKA_POPISU - prilohy.length - 2);
  return sOdkazem(
    {
      author: { name: "Důležité" },
      title: orizni(neprazdny(autor, "Zpráva z chatu"), MAX_DELKA_TITULKU),
      description: neprazdny([text, prilohy].filter((cast) => cast.length > 0).join("\n\n"), "—"),
      color: DISCORD_BARVA_DULEZITE,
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
