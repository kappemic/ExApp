/**
 * Push subscription for the signed-in user. One endpoint belongs to one account.
 */
import { and, eq } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import type { PushOdberResponse, PushVerejnyKlicResponse, PushZkouskaResponse } from "../../src/shared/api-typy/push";
import { PUSH_KLIC_PATH, PUSH_ODBER_PATH, PUSH_ZKOUSKA_PATH } from "../../src/shared/api-typy/push";
import { pushOdbery } from "../../drizzle/schema/push_odbery";
import { vyzadujPrihlaseni, type AutentizovanyRequest } from "./auth";
import { posliChybu, vnitrniChyba } from "./chyby";
import { getDb } from "./db";
import { posliZkousku, verejnyKlicPush } from "./push";
import { jePushSluzba } from "./push-sluzby";

function ctiOdber(telo: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  if (typeof telo !== "object" || telo === null) return null;
  const radek = telo as Record<string, unknown>;
  const endpoint = radek["endpoint"];
  const p256dh = radek["p256dh"];
  const auth = radek["auth"];
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string") {
    return null;
  }
  const cisty = endpoint.trim();
  if (cisty.length > 2000 || !jePushSluzba(cisty)) return null;
  if (p256dh.length === 0 || p256dh.length > 200 || auth.length === 0 || auth.length > 200) {
    return null;
  }
  return { endpoint: cisty, p256dh, auth };
}

export function registrujPush(app: Express): void {
  app.get(PUSH_KLIC_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      const odpoved: PushVerejnyKlicResponse = { verejnyKlic: verejnyKlicPush() };
      res.json(odpoved);
    });
  });

  app.post(PUSH_ODBER_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        if (verejnyKlicPush() === null) {
          posliChybu(res, "PUSH_NENI_NASTAVENY", "Oznámení zatím nejsou na serveru nastavená. Dej vědět správci aplikace.");
          return;
        }
        const odber = ctiOdber(req.body);
        if (odber === null) {
          posliChybu(res, "VALIDATION_ERROR", "Odběr oznámení se nepodařilo uložit.", {
            endpoint: ["Prohlížeč poslal odběr, který neumíme použít."],
          });
          return;
        }
        const userId = (req as AutentizovanyRequest).uzivatel.id;
        try {
          await getDb()
            .insert(pushOdbery)
            .values({ userId, endpoint: odber.endpoint, p256dh: odber.p256dh, auth: odber.auth })
            .onConflictDoUpdate({
              target: pushOdbery.endpoint,
              set: { userId, p256dh: odber.p256dh, auth: odber.auth },
            });
          const odpoved: PushOdberResponse = { ok: true };
          res.status(201).json(odpoved);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  app.post(PUSH_ZKOUSKA_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const telo: unknown = req.body;
        const endpoint =
          typeof telo === "object" && telo !== null ? (telo as Record<string, unknown>)["endpoint"] : undefined;
        if (typeof endpoint !== "string" || endpoint.trim().length === 0) {
          posliChybu(res, "VALIDATION_ERROR", "Chybí zařízení, kam zkoušku poslat.");
          return;
        }
        try {
          // Only the caller's own saved subscription, never an address from the request.
          const vysledek = await posliZkousku((req as AutentizovanyRequest).uzivatel.id, endpoint.trim());
          const odpoved: PushZkouskaResponse = {
            odeslano: vysledek.ok,
            kod: vysledek.ok ? null : vysledek.kod,
            duvod: vysledek.ok ? null : vysledek.duvod,
          };
          res.json(odpoved);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  app.delete(PUSH_ODBER_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const userId = (req as AutentizovanyRequest).uzivatel.id;
        try {
          const telo: unknown = req.body;
          const endpoint =
            typeof telo === "object" && telo !== null
              ? (telo as Record<string, unknown>)["endpoint"]
              : undefined;
          // Vypnutí na jednom zařízení nesmí vypnout oznámení na ostatních.
          const podminka =
            typeof endpoint === "string" && endpoint.trim().length > 0
              ? and(eq(pushOdbery.userId, userId), eq(pushOdbery.endpoint, endpoint.trim()))
              : eq(pushOdbery.userId, userId);
          await getDb().delete(pushOdbery).where(podminka);
          res.json({ ok: true });
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });
}
