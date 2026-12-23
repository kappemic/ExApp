/**
 * Sent / delivered / read state of a conversation, without the caller's own
 * marks. The state gives only times; names go only to the author of a message
 * in a shared chat.
 */

/** GET ?klic= : marks of the other people in the conversation. */
export const STAV_ZPRAV_PATH = "/api/diskuze/stav" as const;
/** POST { klic }: the device received a notification while the app was closed. */
export const DORUCENO_PATH = "/api/diskuze/doruceno" as const;

/** GET ?klic=&zprava= : who has seen my message. Shared chats only. */
export const KDO_VIDEL_PATH = "/api/diskuze/stav/lide" as const;

export interface ClovekStavu {
  id: string;
  jmeno: string;
  avatarUrl: string | null;
}

export interface KdoVidelResponse {
  videli: ClovekStavu[];
  /** Received, not seen yet. */
  doruceno: ClovekStavu[];
}

export function jePoleLidi(hodnota: unknown): hodnota is ClovekStavu[] {
  return (
    Array.isArray(hodnota) &&
    hodnota.every((clovek: unknown) => {
      if (typeof clovek !== "object" || clovek === null) return false;
      const { id, jmeno, avatarUrl } = clovek as Record<string, unknown>;
      return typeof id === "string" && typeof jmeno === "string" && (avatarUrl === null || typeof avatarUrl === "string");
    })
  );
}

export function jeKdoVidel(hodnota: unknown): hodnota is KdoVidelResponse {
  if (typeof hodnota !== "object" || hodnota === null) return false;
  const zaznam = hodnota as Record<string, unknown>;
  return jePoleLidi(zaznam["videli"]) && jePoleLidi(zaznam["doruceno"]);
}

export interface StavKonverzaceResponse {
  /** ISO times, one per person: everything older is read by them. */
  precteno: string[];
  /** ISO times, one per person: everything older reached their device. */
  doruceno: string[];
}

export type DruhStavuZpravy = "odeslano" | "doruceno" | "precteno";

export interface StavZpravy {
  druh: DruhStavuZpravy;
  /** How many people read it. */
  precetlo: number;
}

function jePoleCasu(hodnota: unknown): hodnota is string[] {
  return Array.isArray(hodnota) && hodnota.every((cas) => typeof cas === "string");
}

export function jeStavKonverzace(hodnota: unknown): hodnota is StavKonverzaceResponse {
  if (typeof hodnota !== "object" || hodnota === null) return false;
  const zaznam = hodnota as Record<string, unknown>;
  return jePoleCasu(zaznam["precteno"]) && jePoleCasu(zaznam["doruceno"]);
}

function kolikOd(casy: readonly string[], odeslano: number): number {
  return casy.filter((cas) => Date.parse(cas) >= odeslano).length;
}

/** State of one own message. In a shared chat one other person is enough. */
export function stavZpravy(createdAt: string, stav: StavKonverzaceResponse): StavZpravy {
  const odeslano = Date.parse(createdAt);
  const precetlo = kolikOd(stav.precteno, odeslano);
  if (precetlo > 0) return { druh: "precteno", precetlo };
  return { druh: kolikOd(stav.doruceno, odeslano) > 0 ? "doruceno" : "odeslano", precetlo: 0 };
}

export function popisekStavu(stav: StavZpravy, sPoctem: boolean): string {
  if (stav.druh === "odeslano") return "Odesláno";
  if (stav.druh === "doruceno") return "Doručeno";
  if (!sPoctem) return "Přečteno";
  if (stav.precetlo === 1) return "Přečetl 1 člověk";
  return stav.precetlo < 5 ? `Přečetli ${String(stav.precetlo)} lidé` : `Přečetlo ${String(stav.precetlo)} lidí`;
}
