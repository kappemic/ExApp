/**
 * Validation of PATCH /api/opravneni (main admin): only sent items, each
 * must be a known level.
 */

import {
  KLICE_OPRAVNENI,
  jeUrovenOpravneni,
  type OpravneniNastaveni,
} from "../../../src/shared/api-types";
import type { ChybyPoli, VysledekValidace } from "./spolecne";
import { jeRecord, pridej } from "./spolecne";

export function validujOpravneni(telo: unknown): VysledekValidace<Partial<OpravneniNastaveni>> {
  if (!jeRecord(telo)) {
    return { uspech: false, data: null, chybyPoli: { telo: ["Požadavek musí být JSON objekt."] } };
  }
  const chyby: ChybyPoli = {};
  const data: Partial<OpravneniNastaveni> = {};
  for (const klic of KLICE_OPRAVNENI) {
    if (!Object.hasOwn(telo, klic)) continue;
    const hodnota = telo[klic];
    if (!jeUrovenOpravneni(hodnota)) {
      pridej(chyby, klic, "Vyber, kdo to smí.");
      continue;
    }
    data[klic] = hodnota;
  }
  if (Object.keys(chyby).length > 0) return { uspech: false, data: null, chybyPoli: chyby };
  if (Object.keys(data).length === 0) {
    return { uspech: false, data: null, chybyPoli: { telo: ["Pošli aspoň jedno nastavení."] } };
  }
  return { uspech: true, data, chybyPoli: {} };
}
