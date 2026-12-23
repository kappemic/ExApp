import { describe, expect, it } from "vitest";
import {
  castiPole,
  castiZpravy,
  idPrijemcu,
  nabidkyZminky,
  rozparsujZminky,
  rozpracovanaZminka,
  vlozZminku,
  jmenaPodleId,
  poleDoZpravy,
  zkratSeZminkami,
  zminkyNaJmena,
  zpravaDoPole,
  type ClenProZminku,
} from "../src/shared/zminky";

const LIDE: ClenProZminku[] = [
  { id: "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1", clenstvi: "clen", funkce: null, isAdmin: false, isSuperadmin: false },
  { id: "aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2", clenstvi: "aktivni_clen", funkce: null, isAdmin: false, isSuperadmin: false },
  { id: "aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3", clenstvi: "aktivni_clen", funkce: "vedeni", isAdmin: true, isSuperadmin: false },
  { id: "aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4", clenstvi: "aktivni_clen", funkce: "rada", isAdmin: false, isSuperadmin: false },
];

describe("zmínky", () => {
  it("vezme role, člověka a ignoruje cizí zavináč", () => {
    const text =
      "Ahoj @everyone a @clen, taky @aktivni-clen @user:aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2. Mail a@clen.cz ne.";
    expect(rozparsujZminky(text).map((zminka) => zminka.druh)).toEqual([
      "everyone",
      "clen",
      "aktivni-clen",
      "uzivatel",
    ]);
    expect(rozparsujZminky("@everyone @everyone")).toHaveLength(1);
  });

  it("rozdá příjemce podle členství a vynechá autora", () => {
    const zminky = rozparsujZminky("@clen @vedeni @admin");
    expect(idPrijemcu(zminky, LIDE, LIDE[2]?.id ?? "")).toEqual([
      "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    ]);
    expect(idPrijemcu(rozparsujZminky("@everyone"), LIDE, LIDE[0]?.id ?? "")).toHaveLength(3);
  });

  it("našeptá podle rozepsaného zavináče a vloží token", () => {
    expect(rozpracovanaZminka("nazdar @ve", 10)).toEqual({ od: 7, dotaz: "ve" });
    expect(rozpracovanaZminka("bez", 3)).toBeNull();
    expect(nabidkyZminky("ve", []).map((nabidka) => nabidka.token)).toEqual(["@vedeni"]);
    expect(vlozZminku("ahoj @ve", 5, 8, "@vedeni")).toBe("ahoj @vedeni ");
    expect(castiZpravy("čau @rada")[1]).toMatchObject({ druh: "zminka", popisek: "Rada" });
  });
});

describe("zmínky ukazují jméno, ne id", () => {
  const ID = "aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
  const ID2 = "aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
  const lide = [
    { id: ID, jmeno: "Jan" },
    { id: ID2, jmeno: "Jan Novák" },
  ];

  it("v čistém textu nahradí id jménem, neznámé slovem Člen", () => {
    expect(zminkyNaJmena(`ahoj @user:${ID2.toUpperCase()}!`, jmenaPodleId(lide))).toBe("ahoj @Jan Novák!");
    expect(zminkyNaJmena(`"@user:${ID}"`)).toBe('"@Člen"');
  });

  it("text z pole převede zpátky na značky, delší jméno má přednost", () => {
    const zprava = `Ahoj @user:${ID2}, a (@user:${ID}) @rada`;
    const pole = zpravaDoPole(zprava, jmenaPodleId(lide));
    expect(pole.text).toBe("Ahoj @Jan Novák, a (@Jan) @rada");
    expect(poleDoZpravy(pole.text, pole.vybrane, lide)).toBe(zprava);
    expect(rozparsujZminky(zprava)).toHaveLength(3);
  });

  it("ručně psané jméno platí jen když je jediné, vybraný člověk vždycky", () => {
    const stejni = [{ id: ID, jmeno: "Petr" }, { id: ID2, jmeno: "Petr" }];
    expect(poleDoZpravy("@Petr", new Map(), stejni)).toBe("@Petr");
    expect(poleDoZpravy("@Petr", new Map([["Petr", ID2]]), stejni)).toBe(`@user:${ID2}`);
    expect(poleDoZpravy("mail@Petr @Petra", new Map(), [{ id: ID, jmeno: "Petr" }])).toBe("mail@Petr @Petra");
  });

  it("za vloženým jménem je mezera a v poli se zvýrazní jen zmínka", () => {
    const text = vlozZminku("Ahoj @ja", 5, 8, "@Jan Novák");
    expect(text).toBe("Ahoj @Jan Novák ");
    const casti = castiPole(`${text}přijdeš? @rada`, new Map(), lide);
    expect(casti.filter((cast) => cast.zminka).map((cast) => cast.text)).toEqual(["@Jan Novák", "@rada"]);
    expect(casti.map((cast) => cast.text).join("")).toBe(`${text}přijdeš? @rada`);
  });

  it("neznámý člověk při úpravě o zmínku nepřijde", () => {
    expect(zpravaDoPole(`@user:${ID}`, {}).text).toBe(`@user:${ID}`);
  });

  it("zkrácený náhled nenechá kus id", () => {
    const text = `${"a".repeat(120)} @user:${ID} konec zprávy`;
    expect(zkratSeZminkami(text)).toBe(`${"a".repeat(120)}…`);
    expect(zkratSeZminkami("krátký")).toBe("krátký");
  });
});
