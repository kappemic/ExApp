/**
 * Read-only invite-code check. Does not delete or consume the row.
 */

import { roleKoduNeboClen, type RoleKodu } from "../../src/config/roles";
import { VALIDACNI_ZPRAVY } from "../../src/shared/api-types";

export type RadekKod = {
  code: string;
  expiresAt: Date;
  /** Sloupec `role`; neznámá hodnota spadne na `clen`. */
  role?: string;
};

export type VysledekOvereniKodu =
  | { platny: true; expiresAt: string; role: RoleKodu }
  | { platny: false; chyba: string };

export function rozhodniOvereniKodu(
  radky: readonly RadekKod[],
  kod: string,
  ted: number,
): VysledekOvereniKodu {
  const nalezeny = radky.find((radek) => radek.code === kod);
  if (nalezeny === undefined || nalezeny.expiresAt.getTime() <= ted) {
    return { platny: false, chyba: VALIDACNI_ZPRAVY.kodNeznamy };
  }
  return {
    platny: true,
    expiresAt: nalezeny.expiresAt.toISOString(),
    role: roleKoduNeboClen(nalezeny.role),
  };
}
