/**
 * Discord switches in the DB and the one place routes send through.
 *
 * Fail-open everywhere: a missing table, a dead DB read or a dead Discord
 * never breaks the request that triggered the message. Logs carry only the
 * event, kind and reason, never the webhook URL or the message body.
 */
import { eq } from "drizzle-orm";
import { discordNastaveni } from "../../drizzle/schema/discord_nastaveni";
import {
  VYCHOZI_DISCORD_NASTAVENI,
  type DiscordNastaveni,
  type DruhDiscordZpravy,
} from "../../src/shared/api-types";
import type { Db } from "./db";
import {
  odesliDiscordZpravu,
  stavDiscordWebhooku,
  zaznamenejDiscordOdeslani,
  type DiscordEmbed,
} from "./discord";

/** Přepínače z DB. Chybí-li řádek nebo tabulka, platí výchozí (vše zapnuto). */
export async function nactiDiscordNastaveni(db: Db): Promise<DiscordNastaveni> {
  try {
    const radky = await db.select().from(discordNastaveni).where(eq(discordNastaveni.id, 1)).limit(1);
    const radek = radky[0];
    if (radek === undefined) return { ...VYCHOZI_DISCORD_NASTAVENI };
    return {
      novaVyprava: radek.novaVyprava,
      zmenaVypravy: radek.zmenaVypravy,
      zrusenaVyprava: radek.zrusenaVyprava,
      oznameni: radek.oznameni,
      dulezite: radek.dulezite,
    };
  } catch {
    return { ...VYCHOZI_DISCORD_NASTAVENI };
  }
}

/** Uloží poslané přepínače (upsert jediného řádku) a vrátí celý stav. */
export async function ulozDiscordNastaveni(
  db: Db,
  zmena: Partial<DiscordNastaveni>,
): Promise<DiscordNastaveni> {
  const nove: DiscordNastaveni = { ...(await nactiDiscordNastaveni(db)), ...zmena };
  await db
    .insert(discordNastaveni)
    .values({ id: 1, ...nove, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: discordNastaveni.id,
      set: { ...nove, updatedAt: new Date() },
    });
  return nove;
}

type DruhUdalosti = Exclude<DruhDiscordZpravy, "test">;

/**
 * Pošle zprávu, pokud je její druh zapnutý a webhook nastavený.
 * Volá se až po odpovědi klientovi; nikdy nevyhodí výjimku.
 */
export async function oznamNaDiscord(db: Db, druh: DruhUdalosti, embed: DiscordEmbed): Promise<void> {
  try {
    const stav = stavDiscordWebhooku();
    if (stav !== "nastaveny") {
      console.warn(
        JSON.stringify({
          event: "discord_preskocen",
          zdroj: druh,
          duvod: stav === "chybi" ? "chybi-webhook" : "neplatny-webhook",
        }),
      );
      return;
    }
    const nastaveni = await nactiDiscordNastaveni(db);
    if (!nastaveni[druh]) {
      console.info(JSON.stringify({ event: "discord_preskocen", zdroj: druh, duvod: "vypnuto" }));
      return;
    }
    const vysledek = await odesliDiscordZpravu(embed);
    zaznamenejDiscordOdeslani(druh, vysledek === "odeslano");
    if (vysledek !== "odeslano") {
      console.warn(JSON.stringify({ event: "discord_neodeslano", zdroj: druh }));
    }
  } catch {
    console.warn(JSON.stringify({ event: "discord_neodeslano", zdroj: druh }));
  }
}
