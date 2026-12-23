import { describe, expect, it } from "vitest";
import { ctiAnketu, overHlas, slozAnketu } from "../server/src/ankety";
import {
  anketaSkoncila,
  jeApiAnketa,
  overAnketu,
  poKlepnuti,
  sMymHlasem,
  type ApiAnketa,
  type NovaAnketa,
} from "../src/shared/api-typy/anketa";
import { popisekHlasujicich, popisekKdo } from "../src/lib/anketa-popisky";

const NOVA: NovaAnketa = { moznosti: ["Sobota", "Neděle"], vicOdpovedi: false, trvaniHodin: 24 };
const json = (telo: unknown) => ({ ok: true as const, zdroj: "json" as const, telo });

describe("nová anketa", () => {
  it("ořeže mezery a vynechá prázdné možnosti", () => {
    expect(overAnketu("Kdy?", { ...NOVA, moznosti: [" Sobota ", "", "Neděle"] })).toEqual({ ok: true, data: NOVA });
  });

  it("odmítne chybějící otázku, jednu možnost, stejné možnosti a špatné trvání", () => {
    expect(overAnketu(" ", NOVA).ok).toBe(false);
    expect(overAnketu("Kdy?", { ...NOVA, moznosti: ["Sobota", " "] }).ok).toBe(false);
    expect(overAnketu("Kdy?", { ...NOVA, moznosti: ["Sobota", "sobota"] }).ok).toBe(false);
    expect(overAnketu("Kdy?", { ...NOVA, moznosti: Array.from({ length: 11 }, (_, i) => `m${i}`) }).ok).toBe(false);
    for (const trvaniHodin of [0, 1.5, 721]) expect(overAnketu("Kdy?", { ...NOVA, trvaniHodin }).ok).toBe(false);
    expect(overAnketu("Kdy?", { ...NOVA, trvaniHodin: null }).ok).toBe(true);
  });

  it("server čte anketu z těla zprávy, bez ní je to obyčejná zpráva", () => {
    expect(ctiAnketu(json({ text: "Ahoj" }), "Ahoj")).toEqual({ ok: true, data: null });
    expect(ctiAnketu(json({ text: "Kdy?", anketa: NOVA }), "Kdy?")).toEqual({ ok: true, data: NOVA });
    expect(ctiAnketu(json({ anketa: { ...NOVA, moznosti: [1, 2] } }), "Kdy?").ok).toBe(false);
    expect(ctiAnketu(json({ anketa: { ...NOVA, vicOdpovedi: "ano" } }), "Kdy?").ok).toBe(false);
  });
});

describe("hlasování", () => {
  const radek = { moznosti: ["A", "B", "C"], vicOdpovedi: true, konec: null };
  const hlasy = [
    { userId: "ja", moznost: 2 },
    { userId: "ja", moznost: 0 },
    { userId: "on", moznost: 0 },
  ];
  const anketa: ApiAnketa = slozAnketu(radek, hlasy, "ja");

  it("u možnosti jsou jména podle abecedy, bez načtených lidí jen počty", () => {
    const lide = new Map([
      ["ja", { id: "ja", jmeno: "Zdeněk", avatarUrl: null }],
      ["on", { id: "on", jmeno: "Čeněk", avatarUrl: null }],
    ]);
    const jmena = slozAnketu(radek, hlasy, "ja", lide).moznosti.map((moznost) => moznost.kdo.map((clovek) => clovek.jmeno));
    expect(jmena).toEqual([["Čeněk", "Zdeněk"], [], ["Zdeněk"]]);
    expect(anketa.moznosti.every((moznost) => moznost.kdo.length === 0)).toBe(true);
    expect(popisekKdo(["A", "B"])).toBe("A, B");
    expect(popisekKdo(["A", "B", "C"])).toBe("A, B a 1 další");
    expect(popisekKdo(["A", "B", "C", "D"])).toBe("A, B a další 2");
  });

  it("počítá hlasy i lidi", () => {
    expect(anketa.moznosti.map((moznost) => moznost.hlasu)).toEqual([2, 0, 1]);
    expect(anketa.hlasujicich).toBe(2);
    expect(anketa.moje).toEqual([0, 2]);
    expect(slozAnketu(radek, hlasy, null).moje).toEqual([]);
    expect(jeApiAnketa(anketa)).toBe(true);
  });

  it("server pustí jen platné možnosti a jednu, když je jedna odpověď", () => {
    expect(overHlas({ moznosti: [0, 2, 2] }, radek)).toEqual([0, 2]);
    expect(overHlas({ moznosti: [] }, radek)).toEqual([]);
    for (const moznosti of [[3], [-1], ["0"], "0", undefined]) expect(overHlas({ moznosti }, radek)).toBeNull();
    expect(overHlas({ moznosti: [0, 1] }, { ...radek, vicOdpovedi: false })).toBeNull();
  });

  it("klepnutí přepíná, u jedné odpovědi hlas přesune", () => {
    expect(poKlepnuti(anketa, 1)).toEqual([0, 1, 2]);
    expect(poKlepnuti(anketa, 0)).toEqual([2]);
    expect(poKlepnuti({ ...anketa, vicOdpovedi: false, moje: [0] }, 1)).toEqual([1]);
    expect(poKlepnuti({ ...anketa, vicOdpovedi: false, moje: [0] }, 0)).toEqual([]);
  });

  it("můj hlas se hned promítne do součtů", () => {
    const zrusena = sMymHlasem(anketa, []);
    expect(zrusena.moznosti.map((moznost) => moznost.hlasu)).toEqual([1, 0, 0]);
    expect(zrusena.hlasujicich).toBe(1);
    expect(sMymHlasem(zrusena, [0, 2])).toEqual(anketa);
  });

  it("konec a skloňování", () => {
    expect(anketaSkoncila(anketa, Date.now())).toBe(false);
    expect(anketaSkoncila({ ...anketa, konec: "2026-01-01T10:00:00.000Z" }, Date.parse("2026-01-01T10:00:00.000Z"))).toBe(true);
    expect([0, 1, 3, 5].map(popisekHlasujicich)).toEqual([
      "Zatím nikdo nehlasoval",
      "Hlasoval 1 člověk",
      "Hlasovali 3 lidé",
      "Hlasovalo 5 lidí",
    ]);
  });
});
