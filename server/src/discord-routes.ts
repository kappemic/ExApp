/**
 * Discord settings for admins: switches, webhook state, test message.
 * The webhook URL never leaves the server.
 */
import { eq } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { users } from "../../drizzle/schema/users";
import {
  DISCORD_NASTAVENI_PATH,
  DISCORD_TEST_PATH,
  type DiscordNastaveni,
  type DiscordNastaveniResponse,
  type DiscordTestResponse,
} from "../../src/shared/api-types";
import { vyzadujAdmina, type AutentizovanyRequest } from "./auth";
import { posliChybu, vnitrniChyba } from "./chyby";
import { getDb, type Db } from "./db";
import {
  odesliDiscordZpravu,
  posledniDiscordOdeslani,
  sestavEmbedTest,
  stavDiscordWebhooku,
  zaznamenejDiscordOdeslani,
} from "./discord";
import { nactiDiscordNastaveni, ulozDiscordNastaveni } from "./discord-nastaveni";
import { slozZobrazovaneJmeno } from "./diskuze";
import { validujDiscordNastaveni } from "./validace";

function odpoved(nastaveni: DiscordNastaveni): DiscordNastaveniResponse {
  return {
    nastaveni,
    webhook: stavDiscordWebhooku(),
    posledniOdeslani: posledniDiscordOdeslani(),
  };
}

/** Zobrazované jméno pro patičku zprávy; při chybě DB prázdné. */
export async function jmenoProDiscord(db: Db, userId: string): Promise<string> {
  try {
    const radky = await db
      .select({ jmeno: users.jmeno, prijmeni: users.prijmeni, discordNick: users.discordNick, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const radek = radky[0];
    return radek === undefined ? "" : slozZobrazovaneJmeno(radek);
  } catch {
    return "";
  }
}

export function registrujDiscord(app: Express): void {
  app.get(DISCORD_NASTAVENI_PATH, (req: Request, res: Response) => {
    vyzadujAdmina(req, res, () => {
      void (async (): Promise<void> => {
        try {
          res.json(odpoved(await nactiDiscordNastaveni(getDb())));
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  app.patch(DISCORD_NASTAVENI_PATH, (req: Request, res: Response) => {
    vyzadujAdmina(req, res, () => {
      void (async (): Promise<void> => {
        const overeni = validujDiscordNastaveni(req.body as unknown);
        if (!overeni.uspech || overeni.data === null) {
          posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", overeni.chybyPoli);
          return;
        }
        try {
          res.json(odpoved(await ulozDiscordNastaveni(getDb(), overeni.data)));
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* Zkušební zpráva jde vždy, bez ohledu na přepínače. Čeká na Discord,
     aby admin hned viděl, jestli napojení funguje. */
  app.post(DISCORD_TEST_PATH, (req: Request, res: Response) => {
    vyzadujAdmina(req, res, () => {
      void (async (): Promise<void> => {
        if (stavDiscordWebhooku() !== "nastaveny") {
          posliChybu(
            res,
            "DISCORD_NENI_NASTAVENY",
            "Na serveru chybí platný webhook Discordu. Doplň DISCORD_WEBHOOK_URL na Railway.",
          );
          return;
        }
        const autor = await jmenoProDiscord(getDb(), (req as AutentizovanyRequest).uzivatel.id);
        const vysledek = await odesliDiscordZpravu(sestavEmbedTest(autor));
        zaznamenejDiscordOdeslani("test", vysledek === "odeslano");
        if (vysledek !== "odeslano") {
          posliChybu(res, "DISCORD_NEDORUCENO", "Discord zprávu nepřijal. Zkontroluj webhook a zkus to znovu.");
          return;
        }
        const telo: DiscordTestResponse = { ok: true };
        res.json(telo);
      })();
    });
  });
}
