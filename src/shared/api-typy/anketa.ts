import type { DruhZpravy } from "./diskuze";
import { jePoleLidi, type ClovekStavu } from "./stav-zprav";

/**
 * Poll inside a chat message. The question is the text of the message, so
 * notifications, previews and replies work without knowing about polls.
 * Signed-in readers also see who voted for what.
 */

export const ANKETA = {
  otazkaMaxDelka: 200,
  moznostMaxDelka: 100,
  moznostiMin: 2,
  moznostiMax: 10,
  trvaniMaxHodin: 24 * 30,
} as const;

/** Durations offered in the form. Null = no end. */
export const TRVANI_ANKETY = [
  { hodin: 1, popisek: "1 hodina" },
  { hodin: 6, popisek: "6 hodin" },
  { hodin: 24, popisek: "1 den" },
  { hodin: 72, popisek: "3 dny" },
  { hodin: 168, popisek: "Týden" },
  { hodin: null, popisek: "Bez konce" },
] as const;

/** `anketa` in the body of the send routes, next to `text` (the question). */
export interface NovaAnketa {
  moznosti: string[];
  vicOdpovedi: boolean;
  /** Null = no end. */
  trvaniHodin: number | null;
}

export interface ApiAnketa {
  /** `kdo` is empty for signed-out readers, `hlasu` is always there. */
  moznosti: { text: string; hlasu: number; kdo: ClovekStavu[] }[];
  vicOdpovedi: boolean;
  /** ISO time after which votes are refused. Null = no end. */
  konec: string | null;
  /** Number of people, not votes. */
  hlasujicich: number;
  /** Indexes of the options picked by the signed-in account. */
  moje: number[];
}

export interface HlasovatResponse {
  anketa: ApiAnketa;
}

/** POST {moznosti: number[]} replaces my vote. Empty = take it back. */
export function hlasovatPath(druh: DruhZpravy, id: string): string {
  return `/api/diskuze/zprava/${druh}/${encodeURIComponent(id)}/hlas`;
}

const jePocet = (hodnota: unknown): hodnota is number =>
  typeof hodnota === "number" && Number.isInteger(hodnota) && hodnota >= 0;

export function jeApiAnketa(hodnota: unknown): hodnota is ApiAnketa {
  if (typeof hodnota !== "object" || hodnota === null) return false;
  const { moznosti, vicOdpovedi, konec, hlasujicich, moje } = hodnota as Record<string, unknown>;
  return (
    Array.isArray(moznosti) &&
    moznosti.every((moznost: unknown) => {
      if (typeof moznost !== "object" || moznost === null) return false;
      const { text, hlasu, kdo } = moznost as Record<string, unknown>;
      return typeof text === "string" && jePocet(hlasu) && jePoleLidi(kdo);
    }) &&
    typeof vicOdpovedi === "boolean" &&
    (konec === null || typeof konec === "string") &&
    jePocet(hlasujicich) &&
    Array.isArray(moje) &&
    moje.every(jePocet)
  );
}

export function jeHlasovatOdpoved(hodnota: unknown): hodnota is HlasovatResponse {
  return typeof hodnota === "object" && hodnota !== null && jeApiAnketa((hodnota as Record<string, unknown>)["anketa"]);
}

/** Checks a new poll on both sides. Returns the cleaned poll or a Czech message. */
export function overAnketu(otazka: string, anketa: NovaAnketa): { ok: true; data: NovaAnketa } | { ok: false; chyba: string } {
  const delka = (text: string): number => Array.from(text).length;
  if (otazka.trim().length === 0) return { ok: false, chyba: "Napiš otázku." };
  if (delka(otazka.trim()) > ANKETA.otazkaMaxDelka) {
    return { ok: false, chyba: `Otázka může mít nejvýš ${ANKETA.otazkaMaxDelka} znaků.` };
  }
  const moznosti = anketa.moznosti.map((moznost) => moznost.trim()).filter((moznost) => moznost.length > 0);
  if (moznosti.length < ANKETA.moznostiMin) return { ok: false, chyba: "Přidej aspoň dvě možnosti." };
  if (moznosti.length > ANKETA.moznostiMax) {
    return { ok: false, chyba: `Anketa může mít nejvýš ${ANKETA.moznostiMax} možností.` };
  }
  if (moznosti.some((moznost) => delka(moznost) > ANKETA.moznostMaxDelka)) {
    return { ok: false, chyba: `Možnost může mít nejvýš ${ANKETA.moznostMaxDelka} znaků.` };
  }
  if (new Set(moznosti.map((moznost) => moznost.toLocaleLowerCase("cs"))).size !== moznosti.length) {
    return { ok: false, chyba: "Dvě možnosti jsou stejné." };
  }
  const { trvaniHodin } = anketa;
  if (trvaniHodin !== null && (!Number.isInteger(trvaniHodin) || trvaniHodin < 1 || trvaniHodin > ANKETA.trvaniMaxHodin)) {
    return { ok: false, chyba: "Vyber, jak dlouho má anketa trvat." };
  }
  return { ok: true, data: { moznosti, vicOdpovedi: anketa.vicOdpovedi, trvaniHodin } };
}

export function anketaSkoncila(anketa: ApiAnketa, tedMs: number): boolean {
  return anketa.konec !== null && Date.parse(anketa.konec) <= tedMs;
}

/** My vote after tapping an option: one answer moves, several toggle. */
export function poKlepnuti(anketa: ApiAnketa, index: number): number[] {
  if (anketa.moje.includes(index)) return anketa.moje.filter((polozka) => polozka !== index);
  return anketa.vicOdpovedi ? [...anketa.moje, index].sort((a, b) => a - b) : [index];
}

/** The poll with my vote replaced, before the server answers. Names change only with the answer. */
export function sMymHlasem(anketa: ApiAnketa, moje: readonly number[]): ApiAnketa {
  return {
    ...anketa,
    moje: [...moje],
    hlasujicich: anketa.hlasujicich - Number(anketa.moje.length > 0) + Number(moje.length > 0),
    moznosti: anketa.moznosti.map((moznost, index) => ({
      ...moznost,
      hlasu: moznost.hlasu - Number(anketa.moje.includes(index)) + Number(moje.includes(index)),
    })),
  };
}
