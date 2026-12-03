import { describe, expect, it } from "vitest";
import {
  ctiOznamitNaDiscordu,
  validujDiscordNastaveni,
  validujUpravuExpedice,
  validujVytvoreniExpedice,
} from "../server/src/validace";
import { jeDiscordNastaveniOdpoved } from "../src/shared/api-types";

describe("validujDiscordNastaveni", () => {
  it("vezme jen poslané přepínače", () => {
    const v = validujDiscordNastaveni({ oznameni: false, neznamy: 1 });
    expect(v.uspech).toBe(true);
    expect(v.data).toEqual({ oznameni: false });
  });

  it("odmítne jiný typ než boolean i prázdný patch", () => {
    expect(validujDiscordNastaveni({ novaVyprava: "ano" }).chybyPoli["novaVyprava"]).toBeDefined();
    expect(validujDiscordNastaveni({}).uspech).toBe(false);
    expect(validujDiscordNastaveni(null).uspech).toBe(false);
  });
});

describe("oznamitNaDiscordu u výpravy", () => {
  it("chybí → true, boolean projde, jiný typ je chyba", () => {
    const chyby: Record<string, string[]> = {};
    expect(ctiOznamitNaDiscordu({}, chyby)).toBe(true);
    expect(ctiOznamitNaDiscordu({ oznamitNaDiscordu: false }, chyby)).toBe(false);
    expect(Object.keys(chyby)).toHaveLength(0);
    ctiOznamitNaDiscordu({ oznamitNaDiscordu: "ne" }, chyby);
    expect(chyby["oznamitNaDiscordu"]).toBeDefined();
  });

  it("vytvoření nese příznak, úprava jen když je poslaný", () => {
    const zitra = new Date(Date.now() + 86_400_000 * 10).toISOString().slice(0, 10);
    const nova = validujVytvoreniExpedice({
      nazev: "Brdy",
      datum: zitra,
      sraz: "Zličín 8:00",
      kapacitaCelkem: 0,
      oznamitNaDiscordu: false,
    });
    expect(nova.data?.oznamitNaDiscordu).toBe(false);
    expect(validujUpravuExpedice({ sraz: "Zličín 9:00" }).data).toEqual({ sraz: "Zličín 9:00" });
    expect(validujUpravuExpedice({ oznamitNaDiscordu: false }).data).toEqual({ oznamitNaDiscordu: false });
  });
});

describe("jeDiscordNastaveniOdpoved", () => {
  it("pozná platnou odpověď a odmítne cizí tvar", () => {
    const platna = {
      nastaveni: { novaVyprava: true, zmenaVypravy: true, zrusenaVyprava: false, oznameni: true, dulezite: true },
      webhook: "nastaveny",
      posledniOdeslani: { kdy: "2026-12-03T10:00:00.000Z", druh: "test", ok: true },
    };
    expect(jeDiscordNastaveniOdpoved(platna)).toBe(true);
    expect(jeDiscordNastaveniOdpoved({ ...platna, webhook: "https://discord.com/api/webhooks/x" })).toBe(false);
    expect(jeDiscordNastaveniOdpoved({ ...platna, posledniOdeslani: null })).toBe(true);
  });
});
