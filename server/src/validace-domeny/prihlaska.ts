/** Validace POST /api/expeditions/:id/prihlasit. Tělo ani vzkaz nejsou povinné. */
import { VALIDACE, VALIDACNI_ZPRAVY } from "../../../src/shared/api-types";
import { jeRecord, type VysledekValidace } from "./spolecne";

export function validujPrihlasku(telo: unknown): VysledekValidace<{ vzkaz: string | null }> {
  const vzkaz = jeRecord(telo) ? (telo["vzkaz"] ?? null) : null;
  if (vzkaz === null) return { uspech: true, data: { vzkaz: null }, chybyPoli: {} };
  const cisty = typeof vzkaz === "string" ? vzkaz.trim() : null;
  if (cisty === null || cisty.length > VALIDACE.vzkazMaxDelka) {
    return { uspech: false, data: null, chybyPoli: { vzkaz: [VALIDACNI_ZPRAVY.vzkazDlouhy] } };
  }
  return { uspech: true, data: { vzkaz: cisty.length === 0 ? null : cisty }, chybyPoli: {} };
}
