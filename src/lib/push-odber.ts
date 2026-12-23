/**
 * Browser push subscription. The gesture must come from a click.
 * Dev mode has no service worker, so the call explains that.
 */
import { apiBase } from "./api-base";
import { ctiJsonTelo, jeRecord } from "./api-odpoved";
import { PUSH_KLIC_PATH, PUSH_ODBER_PATH, PUSH_ZKOUSKA_PATH, type PushOdhlaseniRequest, type PushZkouskaRequest } from "../shared/api-typy/push";

export type VysledekOdberu = { ok: true } | { ok: false; chyba: string };

/**
 * The first start from the home screen downloads the whole app (about 2 MB)
 * before the service worker is ready. On an iPhone that storage is separate
 * from Safari, so it always starts from zero and a short wait gave up too soon.
 */
const CEKANI_NA_SW_MS = 30_000;

/** iPads report themselves as a Mac, only the touch points give them away. */
export function jeIosZarizeni(userAgent: string, dotyky: number): boolean {
  return /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && dotyky > 1);
}

function jeIphone(): boolean {
  return jeIosZarizeni(navigator.userAgent, navigator.maxTouchPoints);
}

function jeSamostatneOkno(): boolean {
  const ios = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || ios.standalone === true;
}

function klicZBase64(verejny: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (verejny.length % 4)) % 4);
  const base64 = (verejny + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** Public key from the server, null when push is not set up there. */
async function nactiVerejnyKlic(zaklad: string): Promise<string | null> {
  const odpoved = await fetch(`${zaklad}${PUSH_KLIC_PATH}`, {
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  const telo = await ctiJsonTelo(odpoved);
  const verejny = jeRecord(telo) ? telo["verejnyKlic"] : null;
  return odpoved.ok && typeof verejny === "string" && verejny.length > 0 ? verejny : null;
}

/** False when the subscription belongs to an older VAPID key: the push service rejects those. */
export function maStejnyKlic(klicOdberu: ArrayBuffer | null, klic: Uint8Array): boolean {
  // Some browsers do not expose the key. Then there is nothing to compare.
  if (klicOdberu === null) return true;
  const stary = new Uint8Array(klicOdberu);
  return stary.length === klic.length && stary.every((bajt, i) => bajt === klic[i]);
}

/** Current subscription, replaced when the server has a different key. */
async function prihlasOdber(
  sw: ServiceWorkerRegistration,
  verejny: string,
): Promise<PushSubscription> {
  const klic = klicZBase64(verejny);
  const stavajici = await sw.pushManager.getSubscription();
  if (stavajici !== null) {
    if (maStejnyKlic(stavajici.options.applicationServerKey, klic)) return stavajici;
    await stavajici.unsubscribe();
  }
  return await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: klic });
}

async function registrace(): Promise<ServiceWorkerRegistration> {
  return await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<ServiceWorkerRegistration>((_, reject) => {
      window.setTimeout(() => reject(new Error("sw")), CEKANI_NA_SW_MS);
    }),
  ]);
}

/** Saves the browser subscription on the server (upsert, so repeating is safe). */
async function ulozOdber(odber: PushSubscription): Promise<VysledekOdberu> {
  const zaklad = apiBase();
  if (zaklad.length === 0) return { ok: false, chyba: "Oznámení se nepodařilo uložit." };
  const json = odber.toJSON();
  const endpoint = json.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string") {
    return { ok: false, chyba: "Prohlížeč odběr nevytvořil." };
  }
  const ulozeni = await fetch(`${zaklad}${PUSH_ODBER_PATH}`, {
    method: "POST",
    credentials: "include",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint, p256dh, auth }),
  });
  if (!ulozeni.ok) return { ok: false, chyba: "Oznámení se nepodařilo uložit." };
  return { ok: true };
}

/** Asks the server for a confirmation notification, so a broken setup is visible at once. */
async function zkusOdber(zaklad: string, endpoint: string): Promise<VysledekOdberu> {
  const telo: PushZkouskaRequest = { endpoint };
  const odpoved = await fetch(`${zaklad}${PUSH_ZKOUSKA_PATH}`, {
    method: "POST",
    credentials: "include",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(telo),
  });
  const vysledek = await ctiJsonTelo(odpoved);
  if (odpoved.ok && jeRecord(vysledek) && vysledek["odeslano"] === true) return { ok: true };
  const casti = jeRecord(vysledek)
    ? [vysledek["kod"], vysledek["duvod"]].filter((c) => typeof c === "number" || typeof c === "string")
    : [];
  const kod = casti.length > 0 ? ` (kód ${casti.join(" ")})` : "";
  return { ok: false, chyba: `Zařízení je uložené, ale zkušební oznámení neprošlo${kod}. Dej vědět správci aplikace.` };
}

/**
 * Jestli zařízení opravdu odebírá push. Samotné povolení v prohlížeči nestačí:
 * dá se udělit a odběr pak selže (třeba když server nemá VAPID klíče).
 * Odběr prohlížeče se zároveň znovu uloží na server: srovná to stav po
 * neúspěšném uložení, po přihlášení jiným účtem i po smazání na serveru.
 * Odběr se starým VAPID klíčem se vymění, jinak by tiše nic nechodilo.
 */
export async function maAktivniOdber(): Promise<boolean> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
  try {
    const sw = await registrace();
    const odber = await sw.pushManager.getSubscription();
    if (odber === null) return false;
    const verejny = await nactiVerejnyKlic(apiBase());
    if (verejny === null) return false;
    return (await ulozOdber(await prihlasOdber(sw, verejny))).ok;
  } catch {
    return false;
  }
}

export async function zapniOznameni(): Promise<VysledekOdberu> {
  // Before the feature check: Safari outside the home screen has no push API,
  // so an iPhone would only read that the browser cannot do it.
  if (jeIphone() && !jeSamostatneOkno()) {
    return {
      ok: false,
      chyba: "Na iPhonu otevři ExApp v Safari, dej Sdílet a Přidat na plochu. Oznámení pak zapni v aplikaci spuštěné z té ikony.",
    };
  }
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return {
      ok: false,
      chyba: jeIphone()
        ? "Oznámení potřebují iOS 16.4 nebo novější. Aktualizuj telefon v Nastavení."
        : "Tenhle prohlížeč oznámení na plochu neumí.",
    };
  }
  const povoleni = await Notification.requestPermission();
  if (povoleni !== "granted") {
    return {
      ok: false,
      chyba: jeIphone()
        ? "Oznámení jsou v telefonu zakázaná. Povol je v Nastavení > Oznámení > ExApp."
        : "Oznámení jsou v prohlížeči vypnutá.",
    };
  }
  const zaklad = apiBase();
  if (zaklad.length === 0) return { ok: false, chyba: "Oznámení se nepodařilo zapnout." };
  let sw: ServiceWorkerRegistration;
  try {
    sw = await registrace();
  } catch {
    return {
      ok: false,
      chyba: "Aplikace se ještě nestihla stáhnout do telefonu. Nech ji chvíli otevřenou a zkus to znovu.",
    };
  }
  try {
    const verejny = await nactiVerejnyKlic(zaklad);
    if (verejny === null) {
      return { ok: false, chyba: "Oznámení zatím nejsou na serveru nastavená. Dej vědět správci aplikace." };
    }
    const odber = await prihlasOdber(sw, verejny);
    const ulozeni = await ulozOdber(odber);
    if (!ulozeni.ok) return ulozeni;
    return await zkusOdber(zaklad, odber.endpoint);
  } catch {
    return { ok: false, chyba: "Oznámení se nepodařilo zapnout. Zkus to znovu." };
  }
}

export async function vypniOznameni(): Promise<VysledekOdberu> {
  const zaklad = apiBase();
  try {
    let endpoint: string | null = null;
    if ("serviceWorker" in navigator) {
      const sw = await registrace();
      const odber = await sw.pushManager.getSubscription();
      endpoint = odber?.endpoint ?? null;
      await odber?.unsubscribe();
    }
    // Bez endpointu by server smazal odběry všech zařízení účtu.
    if (zaklad.length > 0 && endpoint !== null) {
      const telo: PushOdhlaseniRequest = { endpoint };
      await fetch(`${zaklad}${PUSH_ODBER_PATH}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(telo),
      });
    }
    return { ok: true };
  } catch {
    return { ok: false, chyba: "Oznámení se nepodařilo vypnout." };
  }
}
