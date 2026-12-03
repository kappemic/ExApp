/**
 * Live chat events (Server-Sent Events). The stream sends `event: zmena`
 * with `{ klic }` only, content is always fetched through the guarded routes.
 */

export const ZIVE_UDALOSTI_PATH = "/api/diskuze/zive" as const;

/** Data of one `zmena` event: the conversation key that changed. */
export interface ZivaZmena {
  klic: string;
}

export function jeZivaZmena(hodnota: unknown): hodnota is ZivaZmena {
  if (typeof hodnota !== "object" || hodnota === null) return false;
  const klic = (hodnota as Record<string, unknown>)["klic"];
  return typeof klic === "string" && klic.length > 0 && klic.length <= 200;
}
