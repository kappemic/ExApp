/**
 * Výběr měsíce a roku v kalendáři pole s datem (`DatumVstup`).
 * Hranice `min` / `max` jsou `YYYY-MM-DD` nebo prázdné.
 */

/** Kolik let ukáže jedna stránka výběru roku (mřížka 3 × 4). */
export const LET_NA_STRANCE = 12;

function dvojciferne(cislo: number): string {
  return String(cislo).padStart(2, "0");
}

/** Celý měsíc leží mimo povolený rozsah, nedá se v něm vybrat žádný den. */
export function mesicMimoRozsah(rok: number, mesic: number, min?: string, max?: string): boolean {
  const prvni = `${String(rok)}-${dvojciferne(mesic)}-01`;
  const posledniDen = new Date(rok, mesic, 0).getDate();
  const posledni = `${String(rok)}-${dvojciferne(mesic)}-${dvojciferne(posledniDen)}`;
  if (min !== undefined && min.length > 0 && posledni < min) return true;
  if (max !== undefined && max.length > 0 && prvni > max) return true;
  return false;
}

/** Celý rok leží mimo povolený rozsah. */
export function rokMimoRozsah(rok: number, min?: string, max?: string): boolean {
  if (min !== undefined && min.length > 0 && rok < Number(min.slice(0, 4))) return true;
  if (max !== undefined && max.length > 0 && rok > Number(max.slice(0, 4))) return true;
  return false;
}

/** Roky jedné stránky výběru, stránka začíná násobkem 12 (2016–2027, 2028–2039). */
export function strankaLet(rok: number): number[] {
  const zacatek = rok - (((rok % LET_NA_STRANCE) + LET_NA_STRANCE) % LET_NA_STRANCE);
  return Array.from({ length: LET_NA_STRANCE }, (_, i) => zacatek + i);
}

/** Český název měsíce s velkým písmenem („Leden“). */
export function nazevMesiceKratce(mesic: number): string {
  const nazev = new Intl.DateTimeFormat("cs-CZ", { month: "long" }).format(new Date(2026, mesic - 1, 1));
  return nazev.charAt(0).toLocaleUpperCase("cs-CZ") + nazev.slice(1);
}
