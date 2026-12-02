import { describe, expect, it } from "vitest";
import { ctiNedavne, ctiStavNahodne, PAMET_NEDAVNYCH, stavNahodne, vyberNahodnou, zapisNedavnou } from "../src/lib/zpevnik-nahodna";

function pametoveUloziste(): Pick<Storage, "getItem" | "setItem"> {
  const pamet = new Map<string, string>();
  return {
    getItem: (klic) => pamet.get(klic) ?? null,
    setItem: (klic, hodnota) => {
      pamet.set(klic, hodnota);
    },
  };
}

describe("náhodná píseň", () => {
  it("prázdná kniha nic nevybere", () => {
    expect(vyberNahodnou([], [])).toBeNull();
  });

  it("jediná píseň padne, i když hrála před chvílí", () => {
    expect(vyberNahodnou(["a"], ["a"])).toBe("a");
  });

  it("nedávné písně vynechá", () => {
    const idcka = ["a", "b", "c", "d", "e", "f"];
    for (let i = 0; i < 20; i += 1) {
      const vybrana = vyberNahodnou(idcka, ["a", "b", "c"], () => i / 20);
      expect(["d", "e", "f"]).toContain(vybrana);
    }
  });

  it("u malé knihy vynechá jen část, aby bylo z čeho vybírat", () => {
    // Tři písně: vynechá se jen ta poslední, další dvě zůstanou.
    expect(vyberNahodnou(["a", "b", "c"], ["a", "b", "c"], () => 0)).toBe("b");
    expect(vyberNahodnou(["a", "b", "c"], ["a", "b", "c"], () => 0.99)).toBe("c");
  });

  it("nahoda 1 nepřeteče za konec", () => {
    expect(vyberNahodnou(["a", "b"], [], () => 1)).toBe("b");
  });
});

describe("paměť nedávných", () => {
  it("drží poslední písně bez duplicit a s limitem", () => {
    const uloziste = pametoveUloziste();
    for (let i = 0; i < PAMET_NEDAVNYCH + 3; i += 1) zapisNedavnou(uloziste, `p${i}`);
    zapisNedavnou(uloziste, "p5");
    const nedavne = ctiNedavne(uloziste);
    expect(nedavne[0]).toBe("p5");
    expect(nedavne).toHaveLength(PAMET_NEDAVNYCH);
    expect(new Set(nedavne).size).toBe(nedavne.length);
  });

  it("rozbitý záznam čte jako prázdný", () => {
    const uloziste = pametoveUloziste();
    uloziste.setItem("exapp:zpevnik:nahodne", "{neni json");
    expect(ctiNedavne(uloziste)).toEqual([]);
  });
});

describe("stav navigace náhodné písně", () => {
  it("přenese seznam id a cizí stav ignoruje", () => {
    expect(ctiStavNahodne(stavNahodne(["a", "b"]))).toEqual(["a", "b"]);
    expect(ctiStavNahodne(null)).toBeNull();
    expect(ctiStavNahodne({ odkud: "/zpevnik" })).toBeNull();
    expect(ctiStavNahodne({ nahodnaZ: [] })).toBeNull();
    expect(ctiStavNahodne({ nahodnaZ: "a" })).toBeNull();
  });
});
