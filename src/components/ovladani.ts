/**
 * Sdílené třídy ovládacích prvků (audit konzistence, prosinec 2026).
 * Stejný vzhled na telefonu i počítači, žádné min-[90rem]: varianty barev a tvarů.
 */

const FOKUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-smrk";

/** Dotyková plocha 44 px u prvků, které jsou vidět menší. */
const DOTYK_44 = "relative before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']";

/** Čip filtru: vidět 36 px, písmo 13 px, aktivní smrk, neaktivní povrch s linkou. */
export function tridaCipu(aktivni: boolean): string {
  return `bez-prejeti ${DOTYK_44} inline-flex h-9 shrink-0 touch-manipulation select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] transition-colors duration-150 ease-out motion-reduce:transition-none ${FOKUS} ${
    aktivni
      ? "border-transparent bg-smrk font-semibold text-papir"
      : "border-linka bg-povrch font-medium text-mech hover:bg-povrch-2 hover:text-inkoust"
  }`;
}

/** Řada čipů. */
export const RADA_CIPU = "flex min-w-0 flex-wrap items-center gap-2";

/** Segmentovaný přepínač: dráha 14 px, volba 11 px (14 − 3 px vnitřní okraj). */
export const PREPINAC_DRAHA = "inline-flex w-fit items-center gap-0.5 rounded-[14px] bg-povrch-2 p-[3px]";

export function tridaVolbyPrepinace(aktivni: boolean): string {
  return `bez-prejeti ${DOTYK_44} inline-flex h-[34px] touch-manipulation select-none items-center justify-center gap-1.5 rounded-[11px] px-3.5 text-[13.5px] transition-colors motion-reduce:transition-none ${FOKUS} ${
    aktivni ? "bg-povrch font-semibold text-inkoust shadow-[0_1px_2px_#1c261514]" : "font-medium text-mech hover:text-inkoust"
  }`;
}

/** Primární tlačítko: 46 px, radius 12, písmo 14 px. */
export const TLACITKO_PRIMARNI = `nahled-press inline-flex h-[46px] shrink-0 touch-manipulation items-center justify-center gap-2 rounded-xl bg-smrk px-[18px] text-sm font-semibold text-papir hover:opacity-90 disabled:opacity-60 ${FOKUS}`;

/** Sekundární tlačítko: stejné rozměry, povrch s linkou. */
export const TLACITKO_SEKUNDARNI = `nahled-press inline-flex h-[46px] shrink-0 touch-manipulation items-center justify-center gap-2 rounded-xl border border-linka bg-povrch px-[18px] text-sm font-semibold text-inkoust hover:bg-povrch-2 disabled:opacity-60 ${FOKUS}`;

/** Pole hledání: 44 px telefon, 46 px počítač, písmo 16 px (iOS nezoomuje). Ikona vlevo, proto pl-10. */
export const POLE_HLEDANI =
  "h-11 w-full rounded-xl border border-linka bg-povrch pl-10 pr-3.5 text-base text-inkoust outline-none placeholder:text-ink-4 focus:border-pole focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-smrk min-[90rem]:h-[46px]";
