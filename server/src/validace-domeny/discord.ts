/**
 * Discord settings validation (PATCH /api/discord/nastaveni) and the
 * optional `oznamitNaDiscordu` flag on expedition create / edit.
 */

import {
  KLICE_DISCORD_NASTAVENI,
  type DiscordNastaveni,
} from "../../../src/shared/api-types";
import type { ChybyPoli, VysledekValidace } from "./spolecne";
import { jeRecord, pridej } from "./spolecne";

/** Jen poslané přepínače, každý musí být boolean. Prázdný patch je chyba. */
export function validujDiscordNastaveni(
  telo: unknown,
): VysledekValidace<Partial<DiscordNastaveni>> {
  if (!jeRecord(telo)) {
    return { uspech: false, data: null, chybyPoli: { telo: ["Požadavek musí být JSON objekt."] } };
  }
  const chyby: ChybyPoli = {};
  const data: Partial<DiscordNastaveni> = {};
  for (const klic of KLICE_DISCORD_NASTAVENI) {
    if (!Object.hasOwn(telo, klic)) continue;
    const hodnota = telo[klic];
    if (typeof hodnota !== "boolean") {
      pridej(chyby, klic, "Hodnota musí být zapnuto, nebo vypnuto.");
      continue;
    }
    data[klic] = hodnota;
  }
  if (Object.keys(chyby).length > 0) return { uspech: false, data: null, chybyPoli: chyby };
  if (Object.keys(data).length === 0) {
    return { uspech: false, data: null, chybyPoli: { telo: ["Pošli aspoň jeden přepínač."] } };
  }
  return { uspech: true, data, chybyPoli: {} };
}

/**
 * Volitelný příznak u výpravy. Chybí → true (oznámit), jiný typ než boolean
 * → chyba pole.
 */
export function ctiOznamitNaDiscordu(telo: unknown, chyby: ChybyPoli): boolean {
  if (!jeRecord(telo) || !Object.hasOwn(telo, "oznamitNaDiscordu")) return true;
  const hodnota = telo["oznamitNaDiscordu"];
  if (typeof hodnota === "boolean") return hodnota;
  pridej(chyby, "oznamitNaDiscordu", "Hodnota musí být zapnuto, nebo vypnuto.");
  return true;
}
