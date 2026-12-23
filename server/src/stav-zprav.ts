/**
 * Sent / delivered / read marks. Reading is stored per conversation already.
 * Delivery is one mark per account: the last time the account's app fetched the
 * overview, or its service worker confirmed a notification.
 */
import { and, eq, inArray, ne, type SQL } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { diskuzePrecteni } from "../../drizzle/schema/diskuze_precteni";
import { jeKonverzaceKlic, konverzacePrecteni } from "../../drizzle/schema/konverzace_precteni";
import { idZeKliceSkupiny } from "../../src/lib/skupiny-pristup";
import type { ApiKonverzace } from "../../src/shared/api-types";
import { DORUCENO_PATH, STAV_ZPRAV_PATH, type StavKonverzaceResponse } from "../../src/shared/api-typy/stav-zprav";
import { jeUcastnikSoukromeho, ucastniciSoukromeho } from "../../src/shared/soukromy-klic";
import { vyzadujPrihlaseni, type AutentizovanyRequest } from "./auth";
import { posliChybu, vnitrniChyba } from "./chyby";
import { getDb, type Db } from "./db";
import { overCteniZpravSkupiny } from "./skupiny";
import { oznamStavKonverzace } from "./zive-udalosti";

/** Reserved key in `konverzace_precteni`. `jeKonverzaceKlic` refuses it, so no client can write it as a read mark. */
export const KLIC_DORUCENI = "doruceno";

type Znacka = { userId: string; cas: Date };

async function zapisDoruceni(db: Db, userId: string): Promise<void> {
  const ted = new Date();
  await db
    .insert(konverzacePrecteni)
    .values({ userId, conversationKey: KLIC_DORUCENI, lastReadAt: ted })
    .onConflictDoUpdate({
      target: [konverzacePrecteni.userId, konverzacePrecteni.conversationKey],
      set: { lastReadAt: ted },
    });
}

/** Conversations whose last message from someone else is newer than the delivery mark. */
export function noveDorucene(
  konverzace: readonly ApiKonverzace[],
  posledniDoruceni: string | undefined,
  userId: string,
): string[] {
  const od = posledniDoruceni === undefined ? 0 : Date.parse(posledniDoruceni);
  return konverzace.flatMap(({ key, lastMessage }) =>
    lastMessage !== null && lastMessage.autorId !== userId && Date.parse(lastMessage.createdAt) > od ? [key] : [],
  );
}

/** The overview reached the app, so everything in it is delivered. Never throws. */
export async function oznacDorucene(
  db: Db,
  userId: string,
  konverzace: readonly ApiKonverzace[],
  posledniDoruceni: string | undefined,
): Promise<void> {
  const klice = noveDorucene(konverzace, posledniDoruceni, userId);
  if (klice.length === 0) return;
  try {
    await zapisDoruceni(db, userId);
    for (const klic of klice) oznamStavKonverzace(klic);
  } catch {
    // Best effort, the next overview tries again.
  }
}

/** Latest mark per person. */
export function slozZnacky(precteni: readonly Znacka[], doruceni: readonly Znacka[]): StavKonverzaceResponse {
  const nejnovejsi = (znacky: readonly Znacka[]): Map<string, Date> => {
    const mapa = new Map<string, Date>();
    for (const { userId, cas } of znacky) {
      const dosud = mapa.get(userId);
      if (dosud === undefined || dosud < cas) mapa.set(userId, cas);
    }
    return mapa;
  };
  const naCasy = (mapa: Map<string, Date>): string[] => [...mapa.values()].map((cas) => cas.toISOString()).sort();
  return { precteno: naCasy(nejnovejsi(precteni)), doruceno: naCasy(nejnovejsi([...precteni, ...doruceni])) };
}

async function nactiStav(db: Db, klic: string, ja: string): Promise<StavKonverzaceResponse> {
  const znacky = async (key: string, navic?: SQL): Promise<Znacka[]> =>
    db
      .select({ userId: konverzacePrecteni.userId, cas: konverzacePrecteni.lastReadAt })
      .from(konverzacePrecteni)
      .where(and(eq(konverzacePrecteni.conversationKey, key), ne(konverzacePrecteni.userId, ja), navic));

  const precteni = await znacky(klic);
  if (klic.startsWith("expedice:")) {
    precteni.push(
      ...(await db
        .select({ userId: diskuzePrecteni.userId, cas: diskuzePrecteni.lastReadAt })
        .from(diskuzePrecteni)
        .where(and(eq(diskuzePrecteni.expediceId, klic.slice("expedice:".length)), ne(diskuzePrecteni.userId, ja)))),
    );
  }
  // Delivery is per account, so keep only people who belong to this conversation.
  // A group has no member list, its members are those who have opened it.
  const lide =
    ucastniciSoukromeho(klic) ?? (idZeKliceSkupiny(klic) === null ? null : precteni.map(({ userId }) => userId));
  if (lide !== null && lide.length === 0) return slozZnacky(precteni, []);
  const doruceni = await znacky(KLIC_DORUCENI, lide === null ? undefined : inArray(konverzacePrecteni.userId, [...lide]));
  return slozZnacky(precteni, doruceni);
}

export function registrujStavZprav(app: Express): void {
  /* GET /api/diskuze/stav?klic= — same right as reading the conversation. */
  app.get(STAV_ZPRAV_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const klic = typeof req.query["klic"] === "string" ? req.query["klic"].trim() : "";
        if (!jeKonverzaceKlic(klic)) {
          posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", { klic: ["Neznámá konverzace."] });
          return;
        }
        const { uzivatel } = req as AutentizovanyRequest;
        if (klic.startsWith("soukrome:") && !jeUcastnikSoukromeho(klic, uzivatel.id)) {
          posliChybu(res, "ZAKAZANO", "Tenhle soukromý chat není tvůj.");
          return;
        }
        try {
          const db = getDb();
          const idSkupiny = idZeKliceSkupiny(klic);
          if (idSkupiny !== null && (await overCteniZpravSkupiny(db, uzivatel, idSkupiny)) !== "ok") {
            posliChybu(res, "NENALEZENO", "Skupina nenalezena.");
            return;
          }
          res.json(await nactiStav(db, klic, uzivatel.id));
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* POST /api/diskuze/doruceno {klic} — private chat, sent by the service worker. */
  app.post(DORUCENO_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const telo: unknown = req.body;
        const klic = typeof telo === "object" && telo !== null ? (telo as Record<string, unknown>)["klic"] : undefined;
        const userId = (req as AutentizovanyRequest).uzivatel.id;
        if (typeof klic !== "string" || !jeUcastnikSoukromeho(klic, userId)) {
          posliChybu(res, "ZAKAZANO", "Tenhle soukromý chat není tvůj.");
          return;
        }
        try {
          await zapisDoruceni(getDb(), userId);
          res.json({ ok: true });
          oznamStavKonverzace(klic);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });
}
