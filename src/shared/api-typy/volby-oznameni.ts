/** Which push notifications a member wants, and muted conversations. Everything is on by default. */

export const VOLBY_OZNAMENI_PATH = "/api/oznameni/volby" as const;
export const KONVERZACE_ZTLUMENI_PATH = "/api/diskuze/konverzace/ztlumeni" as const;

export const DRUHY_OZNAMENI = [
  "noveVypravy",
  "zmenyVyprav",
  "schuzky",
  "zminky",
  "soukrome",
  "prihlasky",
] as const;

export type DruhOznameni = (typeof DRUHY_OZNAMENI)[number];

export function jeDruhOznameni(hodnota: unknown): hodnota is DruhOznameni {
  return DRUHY_OZNAMENI.some((druh) => druh === hodnota);
}

/** GET and PUT response. */
export interface VolbyOznameniResponse {
  vypnute: DruhOznameni[];
}

/** PUT changes one switch, so two open devices never overwrite each other. */
export interface UlozVolbuOznameniRequest {
  druh: DruhOznameni;
  zapnuto: boolean;
}

/** PUT, idempotent. Unread counts are not affected. */
export interface ZtlumitKonverzaciRequest {
  key: string;
  ztlumeno: boolean;
}

export interface ZtlumitKonverzaciResponse {
  ztlumeno: boolean;
}
