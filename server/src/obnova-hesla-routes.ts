/**
 * Zapomenuté heslo bez e-mailu: hlavní admin vytvoří členovi jednorázový kód,
 * člen s ním na přihlášení nastaví nové heslo.
 */
import { and, eq, lte, sql } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import type { PrihlaseniResponse, VytvoritKodHeslaResponse } from "../../src/shared/api-types";
import { KOD_HESLA_PLATNOST_MINUT } from "../../src/shared/api-types";
import { obnovaHesla } from "../../drizzle/schema/obnova_hesla";
import { users } from "../../drizzle/schema/users";
import {
  hashHesla,
  nastavSessionCookie,
  overHesloNeboAtrapa,
  podepisToken,
  toApiUser,
  vyzadujSuperadmina,
  type AutentizovanyRequest,
} from "./auth";
import { posliChybu, vnitrniChyba } from "./chyby";
import { getDb } from "./db";
import { ctiIpZRequestu } from "./diskuze";
import { nahodnyKod } from "./kody";
import { smiPokusOUcet } from "./prihlaseni-limit";
import { validujObnovuHesla } from "./validace";

const MOC_POKUSU = "Pokusů je moc. Počkej chvíli a zkus to znovu.";
/** Stejná hláška pro neznámý e-mail, chybějící i špatný kód, aby nešlo zjišťovat účty. */
const KOD_NESEDI = "Kód nesedí nebo už neplatí. Zkontroluj e-mail i kód, nebo si řekni o nový.";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function registrujObnovuHesla(app: Express): void {
  /* POST /api/users/:id/kod-hesla — jen hlavní admin. Kód se vrátí jen teď,
     v DB zůstane hash. Nový kód zneplatní předchozí. */
  app.post("/api/users/:id/kod-hesla", (req: Request, res: Response) => {
    vyzadujSuperadmina(req, res, () => {
      void (async (): Promise<void> => {
        const surove: unknown = (req.params as Record<string, unknown>)["id"];
        const id = typeof surove === "string" ? surove.trim() : "";
        const ja = (req as AutentizovanyRequest).uzivatel.id;
        if (!UUID.test(id)) {
          posliChybu(res, "NENALEZENO", "Uživatel nenalezen.");
          return;
        }
        if (id.toLowerCase() === ja.toLowerCase()) {
          posliChybu(res, "ZAKAZANO", "Svoje heslo si změň v Profilu.");
          return;
        }
        if (!smiPokusOUcet(ja, Date.now(), "novyKod")) {
          posliChybu(res, "MOC_POZADAVKU", MOC_POKUSU);
          return;
        }
        try {
          const db = getDb();
          const [cil] = await db.select({ id: users.id }).from(users).where(eq(users.id, id)).limit(1);
          if (cil === undefined) {
            posliChybu(res, "NENALEZENO", "Uživatel nenalezen.");
            return;
          }
          const kod = nahodnyKod();
          const createdAt = new Date();
          const zapis = {
            kodHash: await hashHesla(kod),
            createdBy: ja,
            createdAt,
            expiresAt: new Date(createdAt.getTime() + KOD_HESLA_PLATNOST_MINUT * 60_000),
          };
          await db.delete(obnovaHesla).where(lte(obnovaHesla.expiresAt, createdAt));
          await db
            .insert(obnovaHesla)
            .values({ userId: cil.id, ...zapis })
            .onConflictDoUpdate({ target: obnovaHesla.userId, set: zapis });
          const telo: VytvoritKodHeslaResponse = { kod, expiresAt: zapis.expiresAt.toISOString() };
          res.status(201).json(telo);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* POST /api/obnova-hesla — veřejné. Kód platí jednou, úspěch rovnou přihlásí. */
  app.post("/api/obnova-hesla", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      if (!smiPokusOUcet(ctiIpZRequestu(req), Date.now(), "obnova")) {
        posliChybu(res, "MOC_POZADAVKU", MOC_POKUSU);
        return;
      }
      const overeni = validujObnovuHesla(req.body as unknown);
      if (!overeni.uspech || overeni.data === null) {
        posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", overeni.chybyPoli);
        return;
      }
      const { email, kod, heslo } = overeni.data;
      if (!smiPokusOUcet(email, Date.now(), "obnovaEmail")) {
        posliChybu(res, "MOC_POZADAVKU", MOC_POKUSU);
        return;
      }
      try {
        const db = getDb();
        const [zaznam] = await db
          .select({ userId: obnovaHesla.userId, kodHash: obnovaHesla.kodHash, expiresAt: obnovaHesla.expiresAt })
          .from(obnovaHesla)
          .innerJoin(users, eq(users.id, obnovaHesla.userId))
          .where(sql`lower(${users.email}) = ${email}`)
          .limit(1);
        // Bez záznamu se porovná atrapa, odpověď tak trvá stejně dlouho.
        const sedi = await overHesloNeboAtrapa(kod, zaznam?.kodHash);
        if (zaznam === undefined || !sedi) {
          posliChybu(res, "KOD_NEPLATNY", KOD_NESEDI);
          return;
        }
        if (zaznam.expiresAt.getTime() <= Date.now()) {
          posliChybu(res, "KOD_EXPIROVANY", `Kód vypršel (platí ${KOD_HESLA_PLATNOST_MINUT} minut). Řekni si o nový.`);
          return;
        }
        const passwordHash = await hashHesla(heslo);
        const uzivatel = await db.transaction(async (tx) => {
          // Smazání podle hashe: ze dvou souběžných pokusů projde jen jeden.
          const spotrebovane = await tx
            .delete(obnovaHesla)
            .where(and(eq(obnovaHesla.userId, zaznam.userId), eq(obnovaHesla.kodHash, zaznam.kodHash)))
            .returning({ userId: obnovaHesla.userId });
          if (spotrebovane.length === 0) return null;
          const [radek] = await tx
            .update(users)
            .set({ passwordHash })
            .where(eq(users.id, zaznam.userId))
            .returning();
          return radek ?? null;
        });
        if (uzivatel === null) {
          posliChybu(res, "KOD_NEPLATNY", KOD_NESEDI);
          return;
        }
        nastavSessionCookie(res, podepisToken(uzivatel.id));
        const telo: PrihlaseniResponse = { user: toApiUser(uzivatel) };
        res.json(telo);
      } catch {
        vnitrniChyba(res);
      }
    })();
  });
}
