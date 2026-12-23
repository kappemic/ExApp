import { describe, expect, it } from "vitest";
import type { ApiZprava } from "../src/shared/api-types";
import { VALIDACE } from "../src/shared/api-types";
import {
  akceProZpravu,
  citaceZeZpravy,
  druhZKanalu,
  naSmazanou,
  nahradZpravy,
  odkazNaSoukromyChat,
  textKeKopirovani,
  textPreposlani,
  type KontextAkci,
} from "../src/lib/zpravy-akce";

const JA = "11111111-1111-4111-8111-111111111111";
const ON = "22222222-2222-4222-8222-222222222222";
const TED = new Date("2026-12-03T12:00:00Z");

function zprava(castecne: Partial<ApiZprava> = {}): ApiZprava {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    expeditionId: null,
    autorId: JA,
    authorName: "Ty",
    channel: "general",
    text: "Ahoj",
    prilohy: [],
    createdAt: new Date(TED.getTime() - 5 * 60 * 1000).toISOString(),
    ...castecne,
  };
}

const KONTEXT: KontextAkci = {
  currentUserId: JA,
  jeAdmin: false,
  bezLimitu: false,
  smiPsat: true,
  jeSoukrome: false,
  ted: TED,
};

function akce(cile: ApiZprava[], kontext: Partial<KontextAkci> = {}): string[] {
  return akceProZpravu(cile, { ...KONTEXT, ...kontext }).map((polozka) => polozka.akce);
}

describe("akceProZpravu", () => {
  it("vlastní čerstvá zpráva nabídne všechno kromě Napsat autorovi", () => {
    expect(akce([zprava()])).toEqual(["odpovedet", "kopirovat", "preposlat", "videli", "upravit", "smazatUMe", "smazatUVsech"]);
  });

  it("člen po hodině už nesmaže u všech ani neupraví", () => {
    const stara = zprava({ createdAt: new Date(TED.getTime() - 61 * 60 * 1000).toISOString() });
    expect(akce([stara])).not.toContain("smazatUVsech");
    expect(akce([stara])).not.toContain("upravit");
    expect(akce([stara])).toContain("smazatUMe");
  });

  it("rada a vedení mažou a upravují vlastní zprávy bez limitu", () => {
    const stara = zprava({ createdAt: "2025-01-01T00:00:00Z" });
    expect(akce([stara], { bezLimitu: true })).toEqual(expect.arrayContaining(["upravit", "smazatUVsech"]));
  });

  it("cizí zprávu smaže u všech jen admin a upravit ji nejde nikdy", () => {
    const cizi = zprava({ autorId: ON, authorName: "Petr" });
    expect(akce([cizi], { bezLimitu: true })).not.toContain("smazatUVsech");
    expect(akce([cizi], { jeAdmin: true, bezLimitu: true })).toContain("smazatUVsech");
    expect(akce([cizi], { jeAdmin: true, bezLimitu: true })).not.toContain("upravit");
    expect(akce([cizi])).toContain("napsat");
  });

  it("v soukromém chatu chybí Napsat autorovi, bez práva psát chybí Odpovědět", () => {
    const cizi = zprava({ autorId: ON });
    expect(akce([cizi], { jeSoukrome: true })).not.toContain("napsat");
    expect(akce([cizi], { smiPsat: false })).not.toContain("odpovedet");
  });

  it("Kdo to viděl je jen u vlastních zpráv ve společném chatu", () => {
    expect(akce([zprava()])).toContain("videli");
    expect(akce([zprava()], { jeSoukrome: true })).not.toContain("videli");
    expect(akce([zprava({ autorId: ON })])).not.toContain("videli");
  });

  it("smazaná zpráva nabídne jen Smazat u mě, odesílaná ani nepřihlášený nic", () => {
    expect(akce([zprava({ smazana: true, text: "" })])).toEqual(["smazatUMe"]);
    expect(akce([zprava({ id: "optimistic-abc" })])).toEqual([]);
    expect(akce([zprava()], { currentUserId: null })).toEqual([]);
  });

  it("fotka bez textu nejde kopírovat ani upravit", () => {
    const fotka = zprava({ text: "" });
    expect(akce([fotka])).not.toContain("kopirovat");
    expect(akce([fotka])).not.toContain("upravit");
  });

  it("u dávky fotek smaže u všech jen když smí každou", () => {
    const moje = zprava({ text: "" });
    const cizi = zprava({ id: "44444444-4444-4444-8444-444444444444", autorId: ON, text: "" });
    expect(akce([moje, cizi])).not.toContain("smazatUVsech");
    expect(akce([moje, moje])).toContain("smazatUVsech");
  });
});

describe("pomocníci akcí", () => {
  it("náhrobek vymaže text, přílohy, citaci i značku úpravy", () => {
    const puvodni = zprava({
      upravenoAt: TED.toISOString(),
      odpovedNa: { id: "x", authorName: "A", text: "b", smazana: false },
    });
    const nahrobek = naSmazanou(puvodni);
    expect(nahrobek).toMatchObject({ text: "", prilohy: [], smazana: true, upravenoAt: null, odpovedNa: null });
    expect(nahradZpravy([puvodni], new Set([puvodni.id]), naSmazanou)[0]?.smazana).toBe(true);
  });

  it("citace zkrátí dlouhý text a fotku pojmenuje Příloha", () => {
    expect(citaceZeZpravy(zprava({ text: "a".repeat(200) })).text).toHaveLength(138);
    expect(citaceZeZpravy(zprava({ text: "" })).text).toBe("Příloha");
  });

  it("přeposlání uvede autora a vejde se do limitu", () => {
    const dlouha = zprava({ authorName: "Petr", text: "x".repeat(VALIDACE.zpravaTextMaxDelka) });
    const text = textPreposlani(dlouha, [dlouha]);
    expect(text.startsWith("Přeposláno od Petr:\n")).toBe(true);
    expect(Array.from(text).length).toBeLessThanOrEqual(VALIDACE.zpravaTextMaxDelka);
    expect(textPreposlani(zprava({ authorName: "Eva", text: "" }), [zprava({ text: "" })])).toBe("Přeposláno od Eva");
  });

  it("kopírování spojí texty dávky a vynechá prázdné", () => {
    expect(textKeKopirovani([zprava({ text: " a " }), zprava({ text: "" }), zprava({ text: "b" })])).toBe("a\n\nb");
  });

  it("odkaz na soukromý chat vede do konverzace dvojice", () => {
    expect(odkazNaSoukromyChat(JA, ON)).toBe(`/chat?konverzace=${encodeURIComponent(`soukrome:${JA}:${ON}`)}`);
    expect(odkazNaSoukromyChat(null, ON)).toBeNull();
    expect(odkazNaSoukromyChat(JA, null)).toBeNull();
  });

  it("druh zprávy podle kanálu", () => {
    expect(druhZKanalu("soukrome")).toBe("soukroma");
    expect(druhZKanalu("skupina")).toBe("skupina");
    expect(druhZKanalu("expedice")).toBe("zprava");
    expect(druhZKanalu("dulezite")).toBe("zprava");
  });
});
