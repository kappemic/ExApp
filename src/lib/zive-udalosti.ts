/**
 * One shared live-events connection (Server-Sent Events) for the whole app.
 * Opens with the first listener, closes with the last one and while the tab
 * is hidden. After a reconnect every listener gets "*", because events sent
 * while the connection was down are lost and the views must resync.
 * Offline/demo client (empty API base) never connects; polling still runs.
 */
import { useEffect, useRef } from "react";
import { apiBase } from "./api-base";
import { jeZivaZmena, ZIVE_UDALOSTI_PATH } from "../shared/api-typy/zive";

/** "*" = resync everything (after a reconnect). Otherwise a conversation key. */
export type PosluchacZmen = (klic: string) => void;

/** Retry after the server refused the stream (logged out, restart). */
export const OPAKOVANI_PO_ODMITNUTI_MS = 30_000;

const posluchaci = new Set<PosluchacZmen>();
/** Delivered and read marks: these must not refetch messages. */
const posluchaciStavu = new Set<PosluchacZmen>();
let zdroj: EventSource | null = null;
let bylOtevren = false;
let viditelnostNavazana = false;

function rozesli(komu: ReadonlySet<PosluchacZmen>, klic: string): void {
  for (const posluchac of [...komu]) {
    try {
      posluchac(klic);
    } catch {
      /* One broken view must not stop the others. */
    }
  }
}

function otevri(): void {
  if (zdroj !== null || posluchaci.size + posluchaciStavu.size === 0) return;
  if (typeof EventSource === "undefined" || document.hidden) return;
  const zaklad = apiBase();
  if (zaklad.length === 0) return;
  const novy = new EventSource(`${zaklad}${ZIVE_UDALOSTI_PATH}`, { withCredentials: true });
  zdroj = novy;
  novy.addEventListener("open", () => {
    // The first open needs no resync; every later one (reconnect) does.
    if (bylOtevren) {
      rozesli(posluchaci, "*");
      rozesli(posluchaciStavu, "*");
    }
    bylOtevren = true;
  });
  novy.addEventListener("error", () => {
    // Network drops reconnect on their own. A refused stream (401, 5xx)
    // ends as CLOSED, so try again later; polling covers the gap.
    if (novy.readyState !== EventSource.CLOSED || zdroj !== novy) return;
    zdroj = null;
    window.setTimeout(otevri, OPAKOVANI_PO_ODMITNUTI_MS);
  });
  for (const [nazev, komu] of [
    ["zmena", posluchaci],
    ["stav", posluchaciStavu],
  ] as const) {
    novy.addEventListener(nazev, (udalost: MessageEvent<string>) => {
      try {
        const data: unknown = JSON.parse(udalost.data);
        if (jeZivaZmena(data)) rozesli(komu, data.klic);
      } catch {
        /* Ignore a malformed event. */
      }
    });
  }
}

function zavri(): void {
  zdroj?.close();
  zdroj = null;
}

function navazViditelnost(): void {
  if (viditelnostNavazana || typeof document === "undefined") return;
  viditelnostNavazana = true;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      zavri();
      return;
    }
    // Back in front: reconnect; the open handler resyncs the views.
    otevri();
  });
}

function prihlas(kam: Set<PosluchacZmen>, posluchac: PosluchacZmen): () => void {
  kam.add(posluchac);
  navazViditelnost();
  otevri();
  return () => {
    kam.delete(posluchac);
    if (posluchaci.size + posluchaciStavu.size === 0) {
      zavri();
      bylOtevren = false;
    }
  };
}

/** Subscribe to conversation changes. Returns the unsubscribe function. */
export function poslouchejZmeny(posluchac: PosluchacZmen): () => void {
  return prihlas(posluchaci, posluchac);
}

/** Subscribe to delivered and read marks. Returns the unsubscribe function. */
export function poslouchejStav(posluchac: PosluchacZmen): () => void {
  return prihlas(posluchaciStavu, posluchac);
}

/** Whether an event key concerns this conversation ("*" always does). */
export function tykaSeKonverzace(udalost: string, klic: string): boolean {
  return udalost === "*" || udalost.toLowerCase() === klic.toLowerCase();
}

/**
 * React hook: calls `naZmenu` for every change. The latest callback is used
 * without reconnecting. `povoleno=false` skips the subscription.
 */
export function useZmenyKonverzaci(naZmenu: PosluchacZmen, povoleno: boolean = true): void {
  const callbackRef = useRef(naZmenu);
  callbackRef.current = naZmenu;
  useEffect(() => {
    if (!povoleno) return;
    return poslouchejZmeny((klic) => callbackRef.current(klic));
  }, [povoleno]);
}
