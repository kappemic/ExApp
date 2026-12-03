/**
 * Who sees and does what, as set by the main admin in Settings.
 *
 * Each item holds the lowest level that gets it. Levels are ordered:
 * every member < active member < rada and vedení < admin. Admins always
 * pass, so nobody can lock the admins out. Promoting members and editing
 * other profiles stay with the main admin and are not configurable.
 *
 * Shared by client and server: the server enforces it in guards and in
 * the member list, the client only hides what the user cannot use.
 */
import type { Clenstvi, Funkce } from "../../config/roles";

export const OPRAVNENI_PATH = "/api/opravneni" as const;

export const UROVNE_OPRAVNENI = ["clen", "aktivni", "rada", "admin"] as const;
export type UrovenOpravneni = (typeof UROVNE_OPRAVNENI)[number];

export const NAZVY_UROVNI: Record<UrovenOpravneni, string> = {
  clen: "Každý člen",
  aktivni: "Aktivní člen a výš",
  rada: "Rada a vedení",
  admin: "Jen admin",
};

export type KlicOpravneni =
  | "kontaktTelefon"
  | "kontaktNarozeniny"
  | "kontaktEmail"
  | "kontaktDiscord"
  | "sekceClenove"
  | "sekceZebricky"
  | "sekceStatistikyKlubu"
  | "akceVypravy"
  | "akceDulezite"
  | "akceOznameni";

export type SkupinaOpravneni = "kontakty" | "sekce" | "akce";

export const NAZVY_SKUPIN: Record<SkupinaOpravneni, string> = {
  kontakty: "Kontakty členů",
  sekce: "Sekce aplikace",
  akce: "Kdo co smí",
};

export interface PolozkaOpravneni {
  klic: KlicOpravneni;
  skupina: SkupinaOpravneni;
  nazev: string;
  popis: string;
}

export const POLOZKY_OPRAVNENI: readonly PolozkaOpravneni[] = [
  { klic: "kontaktTelefon", skupina: "kontakty", nazev: "Telefon", popis: "Telefon u ostatních členů." },
  { klic: "kontaktNarozeniny", skupina: "kontakty", nazev: "Narozeniny", popis: "Datum narození u ostatních členů." },
  { klic: "kontaktEmail", skupina: "kontakty", nazev: "E-mail", popis: "E-mail u ostatních členů." },
  { klic: "kontaktDiscord", skupina: "kontakty", nazev: "Discord", popis: "Přezdívka na Discordu." },
  { klic: "sekceClenove", skupina: "sekce", nazev: "Členové", popis: "Seznam členů a jejich profily." },
  { klic: "sekceZebricky", skupina: "sekce", nazev: "Žebříčky", popis: "Pořadí podle výprav a kilometrů." },
  { klic: "sekceStatistikyKlubu", skupina: "sekce", nazev: "Statistiky klubu", popis: "Souhrn celého klubu v profilu." },
  { klic: "akceVypravy", skupina: "akce", nazev: "Výpravy a schůzky", popis: "Zakládat, upravovat, uzavírat a mazat." },
  { klic: "akceDulezite", skupina: "akce", nazev: "Psát do Důležité", popis: "Zprávy v kanálu Důležité v chatu." },
  { klic: "akceOznameni", skupina: "akce", nazev: "Oznámení na Discord", popis: "Ruční oznámení do klubového kanálu." },
];

export const KLICE_OPRAVNENI: readonly KlicOpravneni[] = POLOZKY_OPRAVNENI.map((p) => p.klic);

export type OpravneniNastaveni = Record<KlicOpravneni, UrovenOpravneni>;

/** Výchozí hodnoty = chování aplikace před zavedením nastavení. */
export const VYCHOZI_OPRAVNENI: OpravneniNastaveni = {
  kontaktTelefon: "aktivni",
  kontaktNarozeniny: "aktivni",
  kontaktEmail: "clen",
  kontaktDiscord: "clen",
  sekceClenove: "clen",
  sekceZebricky: "clen",
  sekceStatistikyKlubu: "clen",
  akceVypravy: "aktivni",
  akceDulezite: "rada",
  akceOznameni: "aktivni",
};

export type MojeOpravneni = Record<KlicOpravneni, boolean>;

export interface OpravneniResponse {
  nastaveni: OpravneniNastaveni;
  /** Co smí přihlášený uživatel (spočítané serverem). */
  moje: MojeOpravneni;
}

export type UpravitOpravneniRequest = Partial<OpravneniNastaveni>;

export function jeUrovenOpravneni(hodnota: unknown): hodnota is UrovenOpravneni {
  return typeof hodnota === "string" && (UROVNE_OPRAVNENI as readonly string[]).includes(hodnota);
}

/** Úroveň člena: admin > rada a vedení > aktivní člen > člen. */
export function urovenProfilu(profil: {
  clenstvi: Clenstvi;
  funkce: Funkce;
  isAdmin: boolean;
  isSuperadmin?: boolean;
}): UrovenOpravneni {
  if (profil.isAdmin || profil.isSuperadmin === true) return "admin";
  if (profil.funkce === "vedeni" || profil.funkce === "rada") return "rada";
  if (profil.clenstvi === "aktivni_clen") return "aktivni";
  return "clen";
}

export function splnujeUroven(uroven: UrovenOpravneni, minimum: UrovenOpravneni): boolean {
  return UROVNE_OPRAVNENI.indexOf(uroven) >= UROVNE_OPRAVNENI.indexOf(minimum);
}

/** Uložená data (může v nich chybět klíč nebo být nesmysl) → úplné nastavení. */
export function doplnOpravneni(data: unknown): OpravneniNastaveni {
  const vysledek: OpravneniNastaveni = { ...VYCHOZI_OPRAVNENI };
  if (typeof data !== "object" || data === null || Array.isArray(data)) return vysledek;
  const zaznam = data as Record<string, unknown>;
  for (const klic of KLICE_OPRAVNENI) {
    const hodnota = zaznam[klic];
    if (jeUrovenOpravneni(hodnota)) vysledek[klic] = hodnota;
  }
  return vysledek;
}

export function opravneniProUroven(
  nastaveni: OpravneniNastaveni,
  uroven: UrovenOpravneni,
): MojeOpravneni {
  const moje = {} as MojeOpravneni;
  for (const klic of KLICE_OPRAVNENI) moje[klic] = splnujeUroven(uroven, nastaveni[klic]);
  return moje;
}

export function jeOpravneniOdpoved(hodnota: unknown): hodnota is OpravneniResponse {
  if (typeof hodnota !== "object" || hodnota === null || Array.isArray(hodnota)) return false;
  const zaznam = hodnota as Record<string, unknown>;
  const nastaveni = zaznam["nastaveni"];
  const moje = zaznam["moje"];
  if (typeof nastaveni !== "object" || nastaveni === null) return false;
  if (typeof moje !== "object" || moje === null) return false;
  const n = nastaveni as Record<string, unknown>;
  const m = moje as Record<string, unknown>;
  return KLICE_OPRAVNENI.every((klic) => jeUrovenOpravneni(n[klic]) && typeof m[klic] === "boolean");
}
