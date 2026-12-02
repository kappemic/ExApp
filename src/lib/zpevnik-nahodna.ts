/**
 * Náhodná píseň ze zpěvníku. Vybírá z právě nalezených písní (respektuje
 * hledání) a vynechá ty, které padly nedávno, aby se u ohně neopakovaly.
 * Paměť nedávných je jen v sessionStorage: po zavření aplikace začíná znovu.
 */

export const KLIC_NEDAVNYCH = "exapp:zpevnik:nahodne";

/** Kolik posledních písní se nemá opakovat. U malé knihy se zkrátí. */
export const PAMET_NEDAVNYCH = 8;

type Uloziste = Pick<Storage, "getItem" | "setItem">;

export function ctiNedavne(uloziste: Uloziste): string[] {
  try {
    const surove: unknown = JSON.parse(uloziste.getItem(KLIC_NEDAVNYCH) ?? "[]");
    return Array.isArray(surove) ? surove.filter((polozka): polozka is string => typeof polozka === "string") : [];
  } catch {
    return [];
  }
}

export function zapisNedavnou(uloziste: Uloziste, id: string): void {
  const dalsi = [id, ...ctiNedavne(uloziste).filter((polozka) => polozka !== id)].slice(0, PAMET_NEDAVNYCH);
  try {
    uloziste.setItem(KLIC_NEDAVNYCH, JSON.stringify(dalsi));
  } catch {
    // Soukromé okno nebo plné úložiště: náhoda jede dál, jen bez paměti.
  }
}

/**
 * Vybere id náhodné písně. Nedávné vynechá, ale vždy nechá na výběr aspoň
 * polovinu knihy, takže u tří písní se neopakuje jen ta poslední.
 */
export function vyberNahodnou(
  idcka: readonly string[],
  nedavne: readonly string[],
  nahoda: () => number = Math.random,
): string | null {
  if (idcka.length === 0) return null;
  const pamet = Math.min(nedavne.length, Math.floor(idcka.length / 2));
  const vynechat = new Set(nedavne.slice(0, pamet));
  const kandidati = idcka.filter((id) => !vynechat.has(id));
  const zdroj = kandidati.length > 0 ? kandidati : idcka;
  const index = Math.min(zdroj.length - 1, Math.floor(nahoda() * zdroj.length));
  return zdroj[index] ?? null;
}

/**
 * Stav navigace, se kterým seznam otevře náhodnou píseň. Nese id písní, ze
 * kterých se vybíralo, aby „Další náhodná“ držela stejné hledání.
 */
export type StavNahodne = { nahodnaZ: string[] };

export function stavNahodne(idcka: readonly string[]): StavNahodne {
  return { nahodnaZ: [...idcka] };
}

/** Přečte seznam z `location.state`. Cokoli jiného (přímý odkaz, reload bez stavu) vrátí null. */
export function ctiStavNahodne(stav: unknown): string[] | null {
  if (typeof stav !== "object" || stav === null || !("nahodnaZ" in stav)) return null;
  const seznam: unknown = stav.nahodnaZ;
  if (!Array.isArray(seznam)) return null;
  const idcka = seznam.filter((polozka): polozka is string => typeof polozka === "string");
  return idcka.length > 0 ? idcka : null;
}
