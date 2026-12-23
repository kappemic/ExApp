/**
 * Message actions shared by every thread kind:
 * PATCH  /api/diskuze/zprava/:druh/:id        edit text (author, window from mazani-zprav)
 * POST   /api/diskuze/zprava/:druh/:id/skryt  "Smazat u mě" (any reader, any message)
 * Deleting for everyone stays on the per-thread DELETE routes.
 */
import { eq } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { skupinaZpravy } from "../../drizzle/schema/chat_skupiny";
import { skryteZpravy } from "../../drizzle/schema/skryte_zpravy";
import { soukromeZpravy } from "../../drizzle/schema/soukrome_zpravy";
import { zpravy } from "../../drizzle/schema/zpravy";
import { jeDruhZpravy, type DruhZpravy, type UpravitZpravuResponse } from "../../src/shared/api-types";
import { hlaskaZakazuUpravy, maVlastniZpravyBezLimitu } from "../../src/shared/mazani-zprav";
import { jeUcastnikSoukromeho } from "../../src/shared/soukromy-klic";
import { vyzadujPrihlaseni, type AutentizovanyRequest, type SessionUzivatel } from "./auth";
import { posliChybu, vnitrniChyba } from "./chyby";
import { getDb, type Db } from "./db";
import { overCteniZpravSkupiny } from "./skupiny";
import { nactiAnkety } from "./ankety";
import { validujZpravu } from "./validace-domeny/zpravy";
import { oznamZmenuKonverzace } from "./zive-udalosti";
import { jeUuidZpravy, nactiRadkyZprav, type RadekZpravy } from "./zpravy-stav";

export function ctiParametryZpravy(req: Request): { druh: DruhZpravy; id: string } | null {
  const druh = req.params["druh"];
  const id = typeof req.params["id"] === "string" ? req.params["id"].trim() : "";
  if (!jeDruhZpravy(druh) || !jeUuidZpravy(id)) return null;
  return { druh, id };
}

/** The message, if this account may read its thread. */
export async function nactiCitelnouZpravu(
  db: Db,
  druh: DruhZpravy,
  id: string,
  uzivatel: SessionUzivatel,
): Promise<RadekZpravy | null> {
  const radek = (await nactiRadkyZprav(db, druh, [id]))[0];
  if (radek === undefined) return null;
  if (druh === "soukroma" && !jeUcastnikSoukromeho(radek.klic, uzivatel.id)) return null;
  if (druh === "skupina") {
    const skupinaId = radek.klic.slice("skupina:".length);
    if ((await overCteniZpravSkupiny(db, uzivatel, skupinaId)) !== "ok") return null;
  }
  return radek;
}

export function registrujAkceZprav(app: Express): void {
  app.patch("/api/diskuze/zprava/:druh/:id", (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const parametry = ctiParametryZpravy(req);
        if (parametry === null) {
          posliChybu(res, "NENALEZENO", "Zpráva nenalezena.");
          return;
        }
        const overeni = validujZpravu(req.body as unknown);
        if (!overeni.uspech || overeni.data === null) {
          posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", overeni.chybyPoli);
          return;
        }
        const text = overeni.data.text;
        const uzivatel = (req as AutentizovanyRequest).uzivatel;
        try {
          const db = getDb();
          const radek = await nactiCitelnouZpravu(db, parametry.druh, parametry.id, uzivatel);
          if (radek === null || radek.smazanoAt !== null) {
            posliChybu(res, "NENALEZENO", "Zpráva nenalezena.");
            return;
          }
          const duvod = hlaskaZakazuUpravy({
            jeAutor: radek.autorId !== null && radek.autorId === uzivatel.id,
            bezLimitu: maVlastniZpravyBezLimitu(uzivatel),
            createdAt: radek.createdAt,
          });
          if (duvod !== null) {
            posliChybu(res, "ZAKAZANO", duvod);
            return;
          }
          // Changing the question would change what people have voted for.
          if ((await nactiAnkety(db, parametry.druh, [radek.id], null)).size > 0) {
            posliChybu(res, "ZAKAZANO", "Anketu upravit nejde.");
            return;
          }
          const ted = new Date();
          if (parametry.druh === "zprava") {
            await db.update(zpravy).set({ text, upravenoAt: ted }).where(eq(zpravy.id, radek.id));
          } else if (parametry.druh === "soukroma") {
            await db.update(soukromeZpravy).set({ text, upravenoAt: ted }).where(eq(soukromeZpravy.id, radek.id));
          } else {
            await db.update(skupinaZpravy).set({ text, upravenoAt: ted }).where(eq(skupinaZpravy.id, radek.id));
          }
          const odpoved: UpravitZpravuResponse = { ok: true, text, upravenoAt: ted.toISOString() };
          res.json(odpoved);
          oznamZmenuKonverzace(radek.klic);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  app.post("/api/diskuze/zprava/:druh/:id/skryt", (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const parametry = ctiParametryZpravy(req);
        if (parametry === null) {
          posliChybu(res, "NENALEZENO", "Zpráva nenalezena.");
          return;
        }
        const uzivatel = (req as AutentizovanyRequest).uzivatel;
        try {
          const db = getDb();
          const radek = await nactiCitelnouZpravu(db, parametry.druh, parametry.id, uzivatel);
          if (radek === null) {
            posliChybu(res, "NENALEZENO", "Zpráva nenalezena.");
            return;
          }
          await db
            .insert(skryteZpravy)
            .values({ userId: uzivatel.id, druh: parametry.druh, zpravaId: radek.id })
            .onConflictDoNothing();
          res.json({ ok: true });
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });
}
