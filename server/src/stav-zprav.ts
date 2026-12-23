/**
 * Sent / delivered / read marks. Reading is stored per conversation already.
 * Delivery is one mark per account: the last time the account's app fetched the
 * overview, or its service worker confirmed a notification.
 */
import { and, eq, inArray, isNull, ne, type SQL } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { diskuzePrecteni } from "../../drizzle/schema/diskuze_precteni";
import { jeKonverzaceKlic, konverzacePrecteni } from "../../drizzle/schema/konverzace_precteni";
import { skupinaZpravy } from "../../drizzle/schema/chat_skupiny";
import { zpravy } from "../../drizzle/schema/zpravy";
import { idZeKliceSkupiny } from "../../src/lib/skupiny-pristup";
import type { ApiKonverzace } from "../../src/shared/api-types";
import {
  DORUCENO_PATH,
  KDO_VIDEL_PATH,
  STAV_ZPRAV_PATH,
  type ClovekStavu,
  type KdoVidelResponse,
  type StavKonverzaceResponse,
} from "../../src/shared/api-typy/stav-zprav";
import { jeUcastnikSoukromeho, ucastniciSoukromeho } from "../../src/shared/soukromy-klic";
import { vyzadujPrihlaseni, type AutentizovanyRequest } from "./auth";
import { posliChybu, vnitrniChyba } from "./chyby";
import { getDb, type Db } from "./db";
import { slozZobrazovaneJmeno } from "./diskuze";
import { idCtenaruSkupiny, overCteniZpravSkupiny } from "./skupiny";
import { nactiProfily } from "./soukrome";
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
function nejnovejsi(znacky: readonly Znacka[]): Map<string, Date> {
  const mapa = new Map<string, Date>();
  for (const { userId, cas } of znacky) {
    const dosud = mapa.get(userId);
    if (dosud === undefined || dosud < cas) mapa.set(userId, cas);
  }
  return mapa;
}

export function slozZnacky(precteni: readonly Znacka[], doruceni: readonly Znacka[]): StavKonverzaceResponse {
  const naCasy = (mapa: Map<string, Date>): string[] => [...mapa.values()].map((cas) => cas.toISOString()).sort();
  return { precteno: naCasy(nejnovejsi(precteni)), doruceno: naCasy(nejnovejsi([...precteni, ...doruceni])) };
}

/** People who have seen a message sent at `odeslano`, and those who have only received it. */
export function rozdelLidi(
  precteni: readonly Znacka[],
  doruceni: readonly Znacka[],
  odeslano: Date,
): { videli: string[]; doruceno: string[] } {
  const od = (znacky: readonly Znacka[]): string[] =>
    [...nejnovejsi(znacky)].filter(([, cas]) => cas >= odeslano).map(([userId]) => userId);
  const videli = od(precteni);
  return { videli, doruceno: od(doruceni).filter((userId) => !videli.includes(userId)) };
}

async function nactiZnacky(
  db: Db,
  klic: string,
  ja: string,
): Promise<{ precteni: Znacka[]; doruceni: Znacka[] }> {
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
  const idSkupiny = idZeKliceSkupiny(klic);
  const lide = ucastniciSoukromeho(klic) ?? (idSkupiny === null ? null : await idCtenaruSkupiny(db, idSkupiny));
  if (lide !== null && lide.length === 0) return { precteni, doruceni: [] };
  const doruceni = await znacky(KLIC_DORUCENI, lide === null ? undefined : inArray(konverzacePrecteni.userId, [...lide]));
  return { precteni, doruceni };
}

/** When the caller sent this message to this shared chat. Null = not theirs, deleted, or from another chat. */
async function casVlastniZpravy(db: Db, klic: string, id: string, ja: string): Promise<Date | null> {
  const idSkupiny = idZeKliceSkupiny(klic);
  if (idSkupiny !== null) {
    const [radek] = await db
      .select({ cas: skupinaZpravy.createdAt })
      .from(skupinaZpravy)
      .where(
        and(
          eq(skupinaZpravy.id, id),
          eq(skupinaZpravy.skupinaId, idSkupiny),
          eq(skupinaZpravy.autorId, ja),
          isNull(skupinaZpravy.smazanoAt),
        ),
      );
    return radek?.cas ?? null;
  }
  const kde = klic.startsWith("expedice:")
    ? eq(zpravy.expediceId, klic.slice("expedice:".length))
    : and(isNull(zpravy.expediceId), eq(zpravy.kanal, klic));
  const [radek] = await db
    .select({ cas: zpravy.createdAt })
    .from(zpravy)
    .where(and(eq(zpravy.id, id), kde, eq(zpravy.autorId, ja), isNull(zpravy.smazanoAt)));
  return radek?.cas ?? null;
}

async function nactiKdoVidel(db: Db, klic: string, ja: string, odeslano: Date): Promise<KdoVidelResponse> {
  const { precteni, doruceni } = await nactiZnacky(db, klic, ja);
  const { videli, doruceno } = rozdelLidi(precteni, doruceni, odeslano);
  const profily = await nactiProfily(db, [...videli, ...doruceno]);
  const naLidi = (idcka: readonly string[]): ClovekStavu[] =>
    idcka
      .flatMap((id) => {
        const profil = profily.get(id.toLowerCase());
        return profil === undefined
          ? []
          : [{ id, jmeno: slozZobrazovaneJmeno(profil), avatarUrl: profil.avatarUrl ?? null }];
      })
      .sort((a, b) => a.jmeno.localeCompare(b.jmeno, "cs"));
  return { videli: naLidi(videli), doruceno: naLidi(doruceno) };
}

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
          const { precteni, doruceni } = await nactiZnacky(db, klic, uzivatel.id);
          res.json(slozZnacky(precteni, doruceni));
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* GET /api/diskuze/stav/lide?klic=&zprava= — names, only for the author of the message. */
  app.get(KDO_VIDEL_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const klic = typeof req.query["klic"] === "string" ? req.query["klic"].trim() : "";
        const id = typeof req.query["zprava"] === "string" ? req.query["zprava"].trim() : "";
        if (!jeKonverzaceKlic(klic) || klic.startsWith("soukrome:")) {
          posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", { klic: ["Přehled je jen ve společných chatech."] });
          return;
        }
        const { uzivatel } = req as AutentizovanyRequest;
        try {
          const db = getDb();
          const idSkupiny = idZeKliceSkupiny(klic);
          const smiCist = idSkupiny === null || (await overCteniZpravSkupiny(db, uzivatel, idSkupiny)) === "ok";
          const odeslano = smiCist && UUID_RE.test(id) ? await casVlastniZpravy(db, klic, id, uzivatel.id) : null;
          if (odeslano === null) {
            posliChybu(res, "NENALEZENO", "Zpráva nenalezena.");
            return;
          }
          res.json(await nactiKdoVidel(db, klic, uzivatel.id, odeslano));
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
