/**
 * Společné pro tečky nepřečtených zpráv: intervaly pollingu, popisek počtu
 * a označení vlákna výpravy za přečtené. Počty drží `useKonverzacePrehled`.
 */

import { markAsRead } from "../lib/diskuze-api";

/** Výchozí polling 30 s (zadání kroku). */
export const VYCHOZI_UNREAD_POLLING_MS = 30_000 as const;
/** Minimum intervalu — ochrana API před zahlcením. */
export const MIN_UNREAD_POLLING_MS = 10_000 as const;
/** Event pro okamžité zhasnutí tečky po POST read (Box → hook). */
export const DISKUZE_PRECTENO_EVENT = "exapp:discussion-read" as const;

/**
 * Český popisek počtu pro dynamický `aria-label` navigace.
 * 1 → „1 nepřečtená zpráva“, 2–4 → „2 nepřečtené zprávy“,
 * 5+ → „5 nepřečtených zpráv“. Nula a zápor = „žádné nepřečtené zprávy“.
 */
export function popisekNeprectenych(pocet: number): string {
  const cele: number = Number.isFinite(pocet) ? Math.max(0, Math.floor(pocet)) : 0;
  if (cele === 0) return "žádné nepřečtené zprávy";
  if (cele === 1) return "1 nepřečtená zpráva";
  if (cele >= 2 && cele <= 4) return `${cele} nepřečtené zprávy`;
  return `${cele} nepřečtených zpráv`;
}

/**
 * Označení vlákna jako přečteného pro `DiskuzeBox`:
 * volat při zobrazení vlákna (visible) a po úspěšném odeslání zprávy.
 * Po úspěchu zapíše čas i do lastRead cache (`diskuze-api`) a pošle
 * window event, aby přehled konverzací okamžitě zhasnul tečku bez čekání na polling.
 * Vrací true při úspěchu, jinak false (401/404/offline).
 */
export async function oznacVlaknoJakoPrectene(
  idVypravy: string,
): Promise<boolean> {
  const id: string = idVypravy.trim();
  if (id.length === 0) return false;
  const vysledek = await markAsRead(id);
  if (!vysledek.ok) return false;
  try {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(
        new CustomEvent<{ id: string }>(DISKUZE_PRECTENO_EVENT, {
          detail: { id },
        }),
      );
    }
  } catch {
    // Event je jen optimistic — neúspěch nevadí, polling stav dožene.
  }
  return true;
}
