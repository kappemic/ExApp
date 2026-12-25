/** Náhradníci na plné výpravě: kolikátý kdo je a co mu detail nabídne. */
import type { ApiNahradnik } from "../shared/api-types";

/** Pozice od jedničky, 0 = v pořadníku není. */
export function poradiNahradnika(
  nahradnici: readonly ApiNahradnik[] | null,
  userId: string | null,
): number {
  if (nahradnici === null || userId === null) return 0;
  return nahradnici.findIndex((clovek) => clovek.userId === userId) + 1;
}

/**
 * Co může udělat člověk, který na výpravu zatím nejede.
 * `plno` = výprava je plná a pořadník nemá (den odjezdu, starší server).
 */
export type MoznostUcasti = "prihlasit" | "nahradnik" | "ceka" | "plno";

export function moznostUcasti(
  jePlno: boolean,
  nahradnici: readonly ApiNahradnik[] | null,
  userId: string | null,
): MoznostUcasti {
  if (!jePlno) return "prihlasit";
  if (nahradnici === null) return "plno";
  return poradiNahradnika(nahradnici, userId) > 0 ? "ceka" : "nahradnik";
}

export const POPISEK_UCASTI: Record<MoznostUcasti, string> = {
  prihlasit: "Přihlásit se",
  nahradnik: "Chci být náhradník",
  ceka: "Už nechci čekat",
  plno: "Plně obsazeno",
};
