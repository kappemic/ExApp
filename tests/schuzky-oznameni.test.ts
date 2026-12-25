import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { teloZmenySchuzky, teloZruseniSchuzky } from "../server/src/push-texty";
import {
  maSmyslHlasitSchuzku,
  maSmyslHlasitVyskyt,
  popisTerminuSchuzky,
  zmenySchuzky,
  type SchuzkaProOznameni,
} from "../server/src/schuzky";
import { smazSchuzku } from "../src/lib/schuzky-api";

const DNES = "2026-12-25"; // pátek
const jednou: SchuzkaProOznameni = {
  nazev: "Plánování",
  datum: "2027-01-08",
  cas: "18:30",
  mistnost: "Klubovna",
  opakovani: "jednorazova",
};
const tydne: SchuzkaProOznameni = { ...jednou, datum: "2026-12-01", opakovani: "tydenni" }; // úterý

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("co se u schůzky hlásí", () => {
  it("název, termín, čas a místo; stejná schůzka nic", () => {
    expect(zmenySchuzky(jednou, { ...jednou }, DNES)).toEqual([]);
    expect(
      zmenySchuzky(jednou, { ...jednou, nazev: "Porada", datum: "2027-01-09", cas: null, mistnost: " " }, DNES),
    ).toEqual([
      { pole: "Název", nove: "Porada" },
      { pole: "Termín", nove: "9. 1. 2027" },
      { pole: "Čas", nove: "neurčený" },
      { pole: "Místo", nove: "neurčené" },
    ]);
  });

  it("minulá jednorázová mlčí, přesunutá do budoucna se ohlásí", () => {
    const minula = { ...jednou, datum: "2026-12-24" };
    expect(zmenySchuzky(minula, { ...minula, cas: "19:00" }, DNES)).toEqual([]);
    expect(zmenySchuzky(minula, jednou, DNES)).toEqual([{ pole: "Termín", nove: "8. 1. 2027" }]);
    expect(maSmyslHlasitSchuzku(minula, DNES)).toBe(false);
    expect(maSmyslHlasitSchuzku({ ...jednou, datum: DNES }, DNES)).toBe(true);
    expect(maSmyslHlasitSchuzku(tydne, DNES)).toBe(true);
  });

  it("týdenní řada mluví o dni v týdnu", () => {
    expect(popisTerminuSchuzky(tydne, DNES)).toBe("každé úterý");
    expect(popisTerminuSchuzky({ ...tydne, datum: "2027-01-06" }, DNES)).toBe("každou středu od 6. 1. 2027");
  });

  it("zrušený den jen budoucí a jen ten, na který řada vychází", () => {
    expect(maSmyslHlasitVyskyt(tydne, "2026-12-29", DNES)).toBe(true);
    expect(maSmyslHlasitVyskyt(tydne, "2026-12-22", DNES)).toBe(false);
    expect(maSmyslHlasitVyskyt(tydne, "2026-12-30", DNES)).toBe(false);
    expect(maSmyslHlasitVyskyt({ datum: "2027-01-05" }, "2026-12-29", DNES)).toBe(false);
  });
});

describe("texty zpráv o schůzkách", () => {
  it("změna i zrušení vedou do kalendáře", () => {
    expect(teloZmenySchuzky({ nazev: "Porada", zmeny: [{ pole: "Čas", nove: "19:00" }, { pole: "Místo", nove: "Aula" }] })).toEqual({
      title: "Porada",
      body: "Změna schůzky · Čas: 19:00\nMísto: Aula",
      url: "/vypravy?zobrazeni=kalendar",
    });
    expect(teloZruseniSchuzky({ schuzka: jednou }).body).toBe("Zrušeno · schůzka 8. 1. 2027 v 18:30 se nekoná");
    expect(teloZruseniSchuzky({ schuzka: { ...jednou, cas: null } }).body).toBe("Zrušeno · schůzka 8. 1. 2027 se nekoná");
    expect(teloZruseniSchuzky({ schuzka: tydne }).body).toBe("Zrušeno · pravidelná schůzka se už nekoná");
    expect(teloZruseniSchuzky({ schuzka: tydne, vyskyt: "2026-12-29" }).body).toBe(
      "Zrušeno · schůzka 29. 12. 2026 v 18:30 se nekoná\nDalší schůzky platí.",
    );
  });

  it("odesílá se až po odpovědi, na odeslání se nečeká", () => {
    const routy = readFileSync("server/src/schuzky-routes.ts", "utf8");
    expect(routy).not.toMatch(/await oznam/);
    expect(routy.match(/void oznam(Zmenu|Zruseni)Schuzky\(/g)).toHaveLength(3);
  });
});

describe("tiché smazání při úpravě jednoho dne", () => {
  it("posílá tise=1 jen na vyžádání", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.test");
    const volane: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      volane.push(url);
      return Promise.resolve(Response.json({ ok: true }));
    });
    await smazSchuzku("s1", "vyskyt", "2026-12-29", true);
    await smazSchuzku("s1", "rada", undefined, true);
    await smazSchuzku("s1", "vyskyt", "2026-12-29");
    expect(volane.map((url) => new URL(url).searchParams.get("tise"))).toEqual(["1", "1", null]);
  });
});
