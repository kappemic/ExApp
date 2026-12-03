/**
 * Who may delete a message for everyone, or edit it. Shared by client and server.
 *
 * - Admin deletes any message, any time.
 * - Rada and vedení delete and edit their own messages any time.
 * - Členové and aktivní členové delete and edit their own messages only
 *   inside OKNO_SMAZANI_ZPRAVY_MS after sending.
 * - Editing is always author-only; an admin cannot rewrite someone else.
 * "Smazat u mě" has no rule: anyone hides any message for themselves.
 */
export const OKNO_SMAZANI_ZPRAVY_MS: number = 60 * 60 * 1000;

export const HLASKA_OKNO_SMAZANI = "Vlastní zprávu jde smazat u všech jen do hodiny od odeslání." as const;
export const HLASKA_ZAKAZ_SMAZANI = "Tuhle zprávu smazat nemůžeš." as const;
export const HLASKA_OKNO_UPRAVY = "Vlastní zprávu jde upravit jen do hodiny od odeslání." as const;
export const HLASKA_ZAKAZ_UPRAVY = "Upravit jde jen vlastní zprávu." as const;

export interface PravoSmazatZpravu {
  /** Admin or superadmin. Bypasses the window and authorship. */
  jeAdmin: boolean;
  jeAutor: boolean;
  /** Rada or vedení: own messages without the time window. */
  bezLimitu?: boolean;
  createdAt: string | Date;
  ted?: Date;
}

/** Superadmin counts as admin for deleting any message. */
export function jeAdminUcet(ucet: { isAdmin: boolean; isSuperadmin?: boolean }): boolean {
  return ucet.isAdmin || ucet.isSuperadmin === true;
}

/** Rada, vedení and admins handle their own messages without the window. */
export function maVlastniZpravyBezLimitu(ucet: {
  funkce?: string | null;
  isAdmin: boolean;
  isSuperadmin?: boolean;
}): boolean {
  return jeAdminUcet(ucet) || ucet.funkce === "rada" || ucet.funkce === "vedeni";
}

function vOkne(vstup: Omit<PravoSmazatZpravu, "jeAdmin">): boolean {
  if (vstup.bezLimitu === true) return true;
  const cas: Date = vstup.createdAt instanceof Date ? vstup.createdAt : new Date(vstup.createdAt);
  if (Number.isNaN(cas.getTime())) return false;
  const ted: Date = vstup.ted ?? new Date();
  // A timestamp slightly in the future still counts as fresh.
  return ted.getTime() - cas.getTime() <= OKNO_SMAZANI_ZPRAVY_MS;
}

export function smiSmazatZpravu(vstup: PravoSmazatZpravu): boolean {
  if (vstup.jeAdmin) return true;
  if (!vstup.jeAutor) return false;
  return vOkne(vstup);
}

/** Czech refusal when `smiSmazatZpravu` is false. Null when delete is allowed. */
export function hlaskaZakazuSmazani(vstup: PravoSmazatZpravu): string | null {
  if (smiSmazatZpravu(vstup)) return null;
  if (vstup.jeAutor) return HLASKA_OKNO_SMAZANI;
  return HLASKA_ZAKAZ_SMAZANI;
}

export function smiUpravitZpravu(vstup: Omit<PravoSmazatZpravu, "jeAdmin">): boolean {
  return vstup.jeAutor && vOkne(vstup);
}

export function hlaskaZakazuUpravy(vstup: Omit<PravoSmazatZpravu, "jeAdmin">): string | null {
  if (smiUpravitZpravu(vstup)) return null;
  return vstup.jeAutor ? HLASKA_OKNO_UPRAVY : HLASKA_ZAKAZ_UPRAVY;
}
