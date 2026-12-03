/**
 * Browser push subscription. The gesture must come from a click.
 * Dev mode has no service worker, so the call explains that.
 */
import { apiBase } from "./api-base";
import { ctiJsonTelo, jeRecord } from "./api-odpoved";
import { PUSH_KLIC_PATH, PUSH_ODBER_PATH, type PushOdhlaseniRequest } from "../shared/api-typy/push";

export type VysledekOdberu = { ok: true } | { ok: false; chyba: string };

function jeIphone(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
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

async function registrace(): Promise<ServiceWorkerRegistration> {
  return await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<ServiceWorkerRegistration>((_, reject) => {
      window.setTimeout(() => reject(new Error("sw")), 4000);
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

/**
 * Jestli zařízení opravdu odebírá push. Samotné povolení v prohlížeči nestačí:
 * dá se udělit a odběr pak selže (třeba když server nemá VAPID klíče).
 * Odběr prohlížeče se zároveň znovu uloží na server: srovná to stav po
 * neúspěšném uložení, po přihlášení jiným účtem i po smazání na serveru.
 */
export async function maAktivniOdber(): Promise<boolean> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
  try {
    const sw = await registrace();
    const odber = await sw.pushManager.getSubscription();
    if (odber === null) return false;
    return (await ulozOdber(odber)).ok;
  } catch {
    return false;
  }
}

export async function zapniOznameni(): Promise<VysledekOdberu> {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return { ok: false, chyba: "Tenhle prohlížeč oznámení na plochu neumí." };
  }
  if (jeIphone() && !jeSamostatneOkno()) {
    return {
      ok: false,
      chyba: "Na iPhonu přidej ExApp na plochu. Oznámení chodí od iOS 16.4 a jen z ikony na ploše.",
    };
  }
  const povoleni = await Notification.requestPermission();
  if (povoleni !== "granted") {
    return { ok: false, chyba: "Oznámení jsou v prohlížeči vypnutá." };
  }
  const zaklad = apiBase();
  if (zaklad.length === 0) return { ok: false, chyba: "Oznámení se nepodařilo zapnout." };
  try {
    const klicOdpoved = await fetch(`${zaklad}${PUSH_KLIC_PATH}`, {
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    const klicTelo = await ctiJsonTelo(klicOdpoved);
    const verejny = jeRecord(klicTelo) ? klicTelo["verejnyKlic"] : null;
    if (!klicOdpoved.ok || typeof verejny !== "string" || verejny.length === 0) {
      return { ok: false, chyba: "Oznámení zatím nejsou na serveru nastavená. Dej vědět správci aplikace." };
    }
    const sw = await registrace();
    const odber = await sw.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: klicZBase64(verejny),
    });
    return await ulozOdber(odber);
  } catch {
    return {
      ok: false,
      chyba: "Oznámení fungují v nainstalované aplikaci. Tady service worker neběží.",
    };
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
