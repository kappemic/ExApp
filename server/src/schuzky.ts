/**
 * server/src/schuzky.ts — mapování řádků `meetings` na `ApiSchuzka`.
 *
 * `toApiSchuzka` je fail-safe jako u výprav: nevalidní DB řádek → null
 * (volající ho přeskočí). Druhý parametr nese vynechané výskyty týdenní
 * řady (B4) — připojí se jen u `tydenni` a jen když je neprázdný.
 * Strážci occurrence-routy (`jeRozvrhemVyskyt`, `smiSmazatVyskyt`) jsou
 * čisté funkce bez I/O kvůli jednotkovým testům.
 */

import { formatujDatumProDiscord } from "./discord";
import type { Meeting } from "../../drizzle/schema/meetings";
import type { ApiSchuzka } from "../../src/shared/api-types";

const DATUM_YMD = /^\d{4}-\d{2}-\d{2}$/;

function jeOpakovani(hodnota: string): hodnota is ApiSchuzka["opakovani"] {
  return hodnota === "jednorazova" || hodnota === "tydenni";
}

/** DB řádek → API schůzka; nevalidní řádek → null (přeskočit). */
export function toApiSchuzka(
  radek: Meeting,
  vynecheneVyskyty: string[] = [],
): ApiSchuzka | null {
  if (typeof radek.id !== "string" || radek.id.length === 0) return null;
  if (typeof radek.nazev !== "string" || radek.nazev.length === 0) return null;
  if (typeof radek.datum !== "string" || !DATUM_YMD.test(radek.datum)) {
    return null;
  }
  if (
    radek.mistnost !== null &&
    radek.mistnost !== undefined &&
    typeof radek.mistnost !== "string"
  ) {
    return null;
  }
  if (typeof radek.popis !== "string") return null;
  if (typeof radek.opakovani !== "string" || !jeOpakovani(radek.opakovani)) {
    return null;
  }
  const cas = radek.cas ?? null;
  if (cas !== null && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(cas)) return null;
  const schuzka: ApiSchuzka = {
    id: radek.id,
    nazev: radek.nazev,
    datum: radek.datum,
    cas,
    mistnost: radek.mistnost ?? null,
    popis: radek.popis,
    opakovani: radek.opakovani,
  };
  if (radek.opakovani === "tydenni" && vynecheneVyskyty.length > 0) {
    schuzka.vynecheneVyskyty = [...vynecheneVyskyty];
  }
  return schuzka;
}

/**
 * Strážce occurrence-routy: bez `?rozvrhem=vyskyt` se nic nemaže (422).
 */
export function jeRozvrhemVyskyt(hodnota: unknown): boolean {
  return hodnota === "vyskyt";
}

/** Výskyt jde vynechat jen u týdenní řady — jednorázová vrací 422. */
export function smiSmazatVyskyt(opakovani: string): boolean {
  return opakovani === "tydenni";
}

/** Pole schůzky, jejichž změna nebo zrušení se členům hlásí. */
export type SchuzkaProOznameni = Pick<Meeting, "nazev" | "datum" | "cas" | "mistnost" | "opakovani">;

export interface ZmenaPoleSchuzky {
  pole: "Název" | "Termín" | "Čas" | "Místo";
  nove: string;
}

const KAZDY_DEN = [
  "každou neděli",
  "každé pondělí",
  "každé úterý",
  "každou středu",
  "každý čtvrtek",
  "každý pátek",
  "každou sobotu",
] as const;

function denVTydnu(datum: string): number {
  return new Date(`${datum}T00:00:00Z`).getUTCDay();
}

/** "8. 1. 2027", u týdenní "každé úterý", před prvním výskytem i "od 5. 1. 2027". */
export function popisTerminuSchuzky(
  schuzka: Pick<SchuzkaProOznameni, "datum" | "opakovani">,
  dnes: string,
): string {
  const datum = formatujDatumProDiscord(schuzka.datum);
  if (schuzka.opakovani !== "tydenni") return datum;
  const den = KAZDY_DEN[denVTydnu(schuzka.datum)] ?? "každý týden";
  return schuzka.datum > dnes ? `${den} od ${datum}` : den;
}

/** Týdenní řada nemá konec, jednorázová po svém dni už nikoho nezajímá. */
export function maSmyslHlasitSchuzku(
  schuzka: Pick<SchuzkaProOznameni, "datum" | "opakovani">,
  dnes: string,
): boolean {
  return schuzka.opakovani === "tydenni" || schuzka.datum >= dnes;
}

/** Zrušený den se hlásí, jen když na něj řada opravdu vychází a ještě nebyl. */
export function maSmyslHlasitVyskyt(
  rada: Pick<SchuzkaProOznameni, "datum">,
  vyskyt: string,
  dnes: string,
): boolean {
  return vyskyt >= dnes && vyskyt >= rada.datum && denVTydnu(vyskyt) === denVTydnu(rada.datum);
}

/** Co se změnilo z pohledu člena. Popis se nehlásí, stejně jako u výprav. */
export function zmenySchuzky(
  pred: SchuzkaProOznameni,
  po: SchuzkaProOznameni,
  dnes: string,
): ZmenaPoleSchuzky[] {
  if (!maSmyslHlasitSchuzku(pred, dnes) && !maSmyslHlasitSchuzku(po, dnes)) return [];
  const zmeny: ZmenaPoleSchuzky[] = [];
  if (pred.nazev.trim() !== po.nazev.trim()) zmeny.push({ pole: "Název", nove: po.nazev.trim() });
  const termin = popisTerminuSchuzky(po, dnes);
  if (popisTerminuSchuzky(pred, dnes) !== termin) zmeny.push({ pole: "Termín", nove: termin });
  if ((pred.cas ?? "") !== (po.cas ?? "")) zmeny.push({ pole: "Čas", nove: po.cas ?? "neurčený" });
  const misto = (po.mistnost ?? "").trim();
  if ((pred.mistnost ?? "").trim() !== misto) {
    zmeny.push({ pole: "Místo", nove: misto.length > 0 ? misto : "neurčené" });
  }
  return zmeny;
}
