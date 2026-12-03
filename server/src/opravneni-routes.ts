/**
 * Who sees and does what. Every logged-in member reads the settings and their
 * own resolved rights (the client hides sections by them); only the main
 * admin changes them.
 */
import type { Express, Request, Response } from "express";
import { OPRAVNENI_PATH, type OpravneniResponse } from "../../src/shared/api-types";
import {
  vyzadujPrihlaseni,
  vyzadujSuperadmina,
  type AutentizovanyRequest,
} from "./auth";
import { posliChybu, vnitrniChyba } from "./chyby";
import { getDb } from "./db";
import { nactiOpravneni, opravneniProUzivatele, ulozOpravneni } from "./opravneni";
import { validujOpravneni } from "./validace";

export function registrujOpravneni(app: Express): void {
  app.get(OPRAVNENI_PATH, (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          try {
            const nastaveni = await nactiOpravneni(getDb());
            const telo: OpravneniResponse = {
              nastaveni,
              moje: opravneniProUzivatele(nastaveni, (req as AutentizovanyRequest).uzivatel),
            };
            res.json(telo);
          } catch {
            vnitrniChyba(res);
          }
        })();
      });
    })();
  });

  app.patch(OPRAVNENI_PATH, (req: Request, res: Response) => {
    vyzadujSuperadmina(req, res, () => {
      void (async (): Promise<void> => {
        const overeni = validujOpravneni(req.body as unknown);
        if (!overeni.uspech || overeni.data === null) {
          posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", overeni.chybyPoli);
          return;
        }
        try {
          const nastaveni = await ulozOpravneni(getDb(), overeni.data);
          const telo: OpravneniResponse = {
            nastaveni,
            moje: opravneniProUzivatele(nastaveni, (req as AutentizovanyRequest).uzivatel),
          };
          res.json(telo);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });
}
