/** Volby oznámení přihlášeného: přepínače podle druhu a ztlumené konverzace. */
import { eq } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { expeditions } from "../../drizzle/schema/expeditions";
import { jeKonverzaceKlic } from "../../drizzle/schema/konverzace_precteni";
import {
  KONVERZACE_ZTLUMENI_PATH,
  VOLBY_OZNAMENI_PATH,
  jeDruhOznameni,
  type VolbyOznameniResponse,
  type ZtlumitKonverzaciResponse,
} from "../../src/shared/api-typy/volby-oznameni";
import { jeUcastnikSoukromeho } from "../../src/shared/soukromy-klic";
import { vyzadujPrihlaseni, type AutentizovanyRequest } from "./auth";
import { posliChybu, vnitrniChyba } from "./chyby";
import { getDb } from "./db";
import { nactiVypnute, ulozVolbu, ulozZtlumeni } from "./volby-oznameni";

function pole(telo: unknown, klic: string): unknown {
  return typeof telo === "object" && telo !== null ? (telo as Record<string, unknown>)[klic] : undefined;
}

export function registrujVolbyOznameni(app: Express): void {
  /* GET /api/oznameni/volby — USER, jen vlastní volby. */
  app.get(VOLBY_OZNAMENI_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        try {
          const telo: VolbyOznameniResponse = {
            vypnute: await nactiVypnute(getDb(), (req as AutentizovanyRequest).uzivatel.id),
          };
          res.json(telo);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* PUT /api/oznameni/volby {druh, zapnuto} — USER, jeden přepínač. */
  app.put(VOLBY_OZNAMENI_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const druh = pole(req.body, "druh");
        const zapnuto = pole(req.body, "zapnuto");
        if (!jeDruhOznameni(druh) || typeof zapnuto !== "boolean") {
          posliChybu(res, "VALIDATION_ERROR", "Tohle oznámení neznáme.");
          return;
        }
        const userId = (req as AutentizovanyRequest).uzivatel.id;
        try {
          const db = getDb();
          await ulozVolbu(db, userId, druh, zapnuto);
          const telo: VolbyOznameniResponse = { vypnute: await nactiVypnute(db, userId) };
          res.json(telo);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* PUT /api/diskuze/konverzace/ztlumeni {key, ztlumeno} — USER. */
  app.put(KONVERZACE_ZTLUMENI_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const surovy = pole(req.body, "key");
        const ztlumeno = pole(req.body, "ztlumeno");
        const orezany = typeof surovy === "string" ? surovy.trim() : "";
        // Vlastní skupiny oznámení neposílají, není co ztlumit.
        if (!jeKonverzaceKlic(orezany) || orezany.startsWith("skupina:") || typeof ztlumeno !== "boolean") {
          posliChybu(res, "VALIDATION_ERROR", "Tuhle konverzaci ztlumit nejde.");
          return;
        }
        const jeSoukromy = orezany.startsWith("soukrome:");
        const key = jeSoukromy ? orezany.toLowerCase() : orezany;
        const userId = (req as AutentizovanyRequest).uzivatel.id;
        if (jeSoukromy && !jeUcastnikSoukromeho(key, userId)) {
          posliChybu(res, "ZAKAZANO", "Tenhle soukromý chat není tvůj.");
          return;
        }
        try {
          const db = getDb();
          if (key.startsWith("expedice:")) {
            const [vyprava] = await db
              .select({ id: expeditions.id })
              .from(expeditions)
              .where(eq(expeditions.id, key.slice("expedice:".length)));
            if (vyprava === undefined) {
              posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
              return;
            }
          }
          await ulozZtlumeni(db, userId, key, ztlumeno);
          const telo: ZtlumitKonverzaciResponse = { ztlumeno };
          res.json(telo);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });
}
