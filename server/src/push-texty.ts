/**
 * Pure push copy and timing. No DB, no env: push.ts does the sending.
 * The title says who writes or which trip it is, the body carries the content.
 * Texts avoid gendered verbs ("se přihlásil/a"), the app does not know gender.
 */
import {
  formatujDatumProDiscord,
  formatujTerminProDiscord,
  popisTerminuVypravy,
  type ZmenaPoleVypravy,
} from "./discord";
import type { SchuzkaProOznameni, ZmenaPoleSchuzky } from "./schuzky";

export interface PushTelo {
  title: string;
  body: string;
  url: string;
  /** Private chat: the service worker confirms the delivery under this key. */
  klic?: string;
}

const CASOVE_PASMO = "Europe/Prague";
/** Reminders go out from this hour (Prague time) on the day before the trip. */
export const HODINA_PRIPOMINKY = 17;

/**
 * web-push refuses a bare e-mail, so "a@b.cz" becomes "mailto:a@b.cz".
 * Spaces, quotes and angle brackets go too: "mailto: a@b.cz" passes web-push
 * and Google, but Apple answers 403 BadJwtToken and iPhones get nothing.
 */
export function normalizujVapidSubject(hodnota: string): string {
  const cista = hodnota.replace(/[\s"'<>]/g, "");
  if (cista.length === 0 || /^(mailto:|https:\/\/)/i.test(cista)) return cista;
  return cista.includes("@") ? `mailto:${cista}` : `https://${cista}`;
}

/**
 * Contact signed into every push. The public https address of the app goes
 * first: Apple accepts it, while a contact with localhost, ".local" or a
 * doubled "mailto:" ends as 403 BadJwtToken (checked against web.push.apple.com).
 * VAPID_SUBJECT is used only when the app has no public address.
 */
export function vyberVapidSubject(verejnaAdresa: string | null, zEnv: string): string {
  if (verejnaAdresa !== null && URL.canParse(verejnaAdresa)) {
    const { protocol, hostname, origin } = new URL(verejnaAdresa);
    if (protocol === "https:" && hostname.includes(".") && !hostname.endsWith(".local")) return origin;
  }
  return normalizujVapidSubject(zEnv);
}

/** Reason from the push service, e.g. Apple's {"reason":"BadJwtToken"}. A plain code only, never free text. */
export function duvodOdmitnuti(telo: unknown): string | null {
  if (typeof telo !== "string") return null;
  return /"reason"\s*:\s*"([A-Za-z]{1,40})"/.exec(telo)?.[1] ?? null;
}

export function nahledTextu(text: string): string {
  const cisty = text.replace(/\s+/g, " ").trim();
  if (cisty.length === 0) return "📎 Příloha";
  if (cisty.length <= 140) return cisty;
  return `${cisty.slice(0, 137)}…`;
}

function jmenoNeboClen(jmeno: string): string {
  const ciste = jmeno.trim();
  return ciste.length > 0 ? ciste : "Člen";
}

export function odkazNaVypravuVAplikaci(id: string): string {
  return `/vypravy/${encodeURIComponent(id)}`;
}

export function odkazNaKonverzaci(klic: string): string {
  return `/chat?konverzace=${encodeURIComponent(klic)}`;
}

/** Recipients without the author and without duplicates. */
export function prijemciBezAutora(
  ids: readonly (string | null)[],
  autorId: string | null,
): string[] {
  const autor = autorId?.toLowerCase() ?? null;
  const videne = new Set<string>();
  const vysledek: string[] = [];
  for (const id of ids) {
    if (id === null) continue;
    const klic = id.toLowerCase();
    if (klic === autor || videne.has(klic)) continue;
    videne.add(klic);
    vysledek.push(id);
  }
  return vysledek;
}

function obsazenost(pocet: number, kapacita: number): string {
  if (kapacita <= 0) return `Přihlášeno ${String(pocet)}`;
  return `Obsazeno ${String(pocet)} z ${String(kapacita)}`;
}

export function teloPrihlaseni(vstup: {
  akce: "prihlaseni" | "odhlaseni";
  vypravaId: string;
  nazev: string;
  jmeno: string;
  pocet: number;
  kapacita: number;
  vzkaz?: string | null;
}): PushTelo {
  const co = vstup.akce === "prihlaseni" ? "přihláška" : "odhlášení";
  const vzkaz = vstup.vzkaz ? `\n„${nahledTextu(vstup.vzkaz)}“` : "";
  return {
    title: vstup.nazev.trim(),
    body: `${jmenoNeboClen(vstup.jmeno)} · ${co}\n${obsazenost(vstup.pocet, vstup.kapacita)}${vzkaz}`,
    url: odkazNaVypravuVAplikaci(vstup.vypravaId),
  };
}

/** Místo se uvolnilo a náhradník je přihlášený. */
export function teloPosunuNahradnika(vstup: { id: string; nazev: string; datum: string; datumDo: string | null }): PushTelo {
  return {
    title: vstup.nazev.trim(),
    body: `Uvolnilo se místo, jedeš! · ${popisTerminuVypravy(vstup.datum, vstup.datumDo)}`,
    url: odkazNaVypravuVAplikaci(vstup.id),
  };
}

export function teloNoveVypravy(vstup: {
  id: string;
  nazev: string;
  datum: string;
  datumDo: string | null;
  porada: string;
}): PushTelo {
  const radky = [`Nová výprava · ${popisTerminuVypravy(vstup.datum, vstup.datumDo)}`];
  if (vstup.porada.trim().length > 0) radky.push(`Pořádá: ${vstup.porada.trim()}`);
  return {
    title: vstup.nazev.trim(),
    body: radky.join("\n"),
    url: odkazNaVypravuVAplikaci(vstup.id),
  };
}

export function teloZmenyVypravy(vstup: {
  id: string;
  nazev: string;
  zmeny: readonly ZmenaPoleVypravy[];
}): PushTelo {
  const popis = vstup.zmeny.map((zmena) => `${zmena.pole}: ${zmena.nove}`).join("\n");
  return {
    title: vstup.nazev.trim(),
    body: `Změna · ${popis.length > 0 ? popis : "podívej se na detail výpravy"}`,
    url: odkazNaVypravuVAplikaci(vstup.id),
  };
}

export function teloZruseniVypravy(vstup: {
  nazev: string;
  datum: string;
  datumDo: string | null;
}): PushTelo {
  return {
    title: vstup.nazev.trim(),
    body: `Zrušeno · ${formatujTerminProDiscord(vstup.datum, vstup.datumDo)} se nekoná`,
    url: "/vypravy",
  };
}

const KALENDAR_V_APLIKACI = "/vypravy?zobrazeni=kalendar";

export function teloZmenySchuzky(vstup: {
  nazev: string;
  zmeny: readonly ZmenaPoleSchuzky[];
}): PushTelo {
  return {
    title: vstup.nazev.trim(),
    body: `Změna schůzky · ${vstup.zmeny.map((zmena) => `${zmena.pole}: ${zmena.nove}`).join("\n")}`,
    url: KALENDAR_V_APLIKACI,
  };
}

/** `vyskyt` = jeden vynechaný den týdenní řady, jinak končí celá schůzka. */
export function teloZruseniSchuzky(vstup: {
  schuzka: Pick<SchuzkaProOznameni, "nazev" | "datum" | "cas" | "opakovani">;
  vyskyt?: string;
}): PushTelo {
  const { nazev, datum, cas, opakovani } = vstup.schuzka;
  const den = `${formatujDatumProDiscord(vstup.vyskyt ?? datum)}${cas === null ? "" : ` v ${cas}`}`;
  let body = `Zrušeno · schůzka ${den} se nekoná`;
  if (vstup.vyskyt !== undefined) body += "\nDalší schůzky platí.";
  else if (opakovani === "tydenni") body = "Zrušeno · pravidelná schůzka se už nekoná";
  return { title: nazev.trim(), body, url: KALENDAR_V_APLIKACI };
}

export function teloPripominky(vstup: { id: string; nazev: string; sraz: string }): PushTelo {
  const sraz = vstup.sraz.trim();
  return {
    title: `Zítra: ${vstup.nazev.trim()}`,
    body: sraz.length > 0 ? `Sraz: ${sraz}` : "Zítra se vyráží.",
    url: odkazNaVypravuVAplikaci(vstup.id),
  };
}

/** Only the name on top: that is how a private message differs from a mention. */
export function teloSoukrome(vstup: { autorJmeno: string; text: string; klic: string }): PushTelo {
  return {
    title: jmenoNeboClen(vstup.autorJmeno),
    body: nahledTextu(vstup.text),
    url: odkazNaKonverzaci(vstup.klic),
  };
}

export function teloZminky(vstup: {
  kanal: "general" | "dulezite" | "expedice";
  autorJmeno: string;
  text: string;
  vyprava?: { id: string; nazev: string };
}): PushTelo {
  const jmeno = jmenoNeboClen(vstup.autorJmeno);
  const body = nahledTextu(vstup.text);
  if (vstup.kanal === "expedice" && vstup.vyprava !== undefined) {
    return {
      title: `${jmeno} · ${vstup.vyprava.nazev.trim()}`,
      body,
      url: odkazNaKonverzaci(`expedice:${vstup.vyprava.id}`),
    };
  }
  return {
    title: `${jmeno} · ${vstup.kanal === "dulezite" ? "Důležité" : "Obecný"}`,
    body,
    url: odkazNaKonverzaci(vstup.kanal === "dulezite" ? "dulezite" : "general"),
  };
}

function castiVPraze(ted: Date): { rok: number; mesic: number; den: number; hodina: number } {
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: CASOVE_PASMO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const mapa = new Map(format.formatToParts(ted).map((cast) => [cast.type, cast.value]));
  return {
    rok: Number(mapa.get("year")),
    mesic: Number(mapa.get("month")),
    den: Number(mapa.get("day")),
    hodina: Number(mapa.get("hour")),
  };
}

/** Evening of the day before, Prague time. */
export function jeCasNaPripominku(ted: Date): boolean {
  return castiVPraze(ted).hodina >= HODINA_PRIPOMINKY;
}

/** Tomorrow's date in Prague as YYYY-MM-DD. */
export function zitrekVPraze(ted: Date): string {
  const { rok, mesic, den } = castiVPraze(ted);
  const zitra = new Date(Date.UTC(rok, mesic - 1, den + 1));
  const m = String(zitra.getUTCMonth() + 1).padStart(2, "0");
  const d = String(zitra.getUTCDate()).padStart(2, "0");
  return `${String(zitra.getUTCFullYear())}-${m}-${d}`;
}
