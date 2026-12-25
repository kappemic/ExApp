import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  jeCasNaPripominku,
  prijemciBezAutora,
  teloNoveVypravy,
  teloPrihlaseni,
  teloPripominky,
  teloSoukrome,
  teloZmenyVypravy,
  teloZminky,
  teloZruseniVypravy,
  zitrekVPraze,
} from "../server/src/push-texty";

describe("prijemciBezAutora", () => {
  it("drops the author, nulls and duplicates, case-insensitive", () => {
    expect(prijemciBezAutora(["A", null, "b", "a", "B", "c"], "c")).toEqual(["A", "b"]);
  });

  it("organiser signing up to own trip gets nothing", () => {
    expect(prijemciBezAutora(["org"], "org")).toEqual([]);
    expect(prijemciBezAutora([null], "x")).toEqual([]);
  });
});

describe("push copy", () => {
  it("sign-up shows name and capacity, links to the trip", () => {
    expect(
      teloPrihlaseni({ akce: "prihlaseni", vypravaId: "krk 1", nazev: "Krkonoše", jmeno: "Petr Novák", pocet: 5, kapacita: 12 }),
    ).toEqual({ title: "Krkonoše", body: "Petr Novák · přihláška\nObsazeno 5 z 12", url: "/vypravy/krk%201" });
    expect(
      teloPrihlaseni({ akce: "odhlaseni", vypravaId: "k", nazev: "K", jmeno: " ", pocet: 3, kapacita: 0 }).body,
    ).toBe("Člen · odhlášení\nPřihlášeno 3");
    expect(
      teloPrihlaseni({ akce: "prihlaseni", vypravaId: "k", nazev: "K", jmeno: "Petr", pocet: 3, kapacita: 0, vzkaz: "Vezmu auto" }).body,
    ).toBe("Petr · přihláška\nPřihlášeno 3\n„Vezmu auto“");
  });

  it("new trip, change, cancel and reminder", () => {
    expect(
      teloNoveVypravy({ id: "a", nazev: "Brdy", datum: "2026-12-12", datumDo: "2026-12-13", porada: "Jan Novák" }),
    ).toEqual({ title: "Brdy", body: "Nová výprava · od 12. 12. do 13. 12. 2026\nPořádá: Jan Novák", url: "/vypravy/a" });
    expect(
      teloZmenyVypravy({ id: "a", nazev: "Brdy", zmeny: [{ pole: "Sraz", puvodne: "x", nove: "Anděl 7:30" }] }),
    ).toEqual({ title: "Brdy", body: "Změna · Sraz: Anděl 7:30", url: "/vypravy/a" });
    expect(teloZruseniVypravy({ nazev: "Brdy", datum: "2026-12-12", datumDo: null })).toEqual({
      title: "Brdy",
      body: "Zrušeno · 12. 12. 2026 se nekoná",
      url: "/vypravy",
    });
    expect(teloPripominky({ id: "a", nazev: "Brdy", sraz: "" })).toEqual({
      title: "Zítra: Brdy",
      body: "Zítra se vyráží.",
      url: "/vypravy/a",
    });
  });

  it("trip discussion mention opens the trip conversation", () => {
    const telo = teloZminky({ kanal: "expedice", autorJmeno: "Eva", text: "@clen  ahoj", vyprava: { id: "brdy", nazev: "Brdy" } });
    expect(telo).toEqual({ title: "Eva · Brdy", body: "@clen ahoj", url: "/chat?konverzace=expedice%3Abrdy" });
    expect(teloZminky({ kanal: "dulezite", autorJmeno: "", text: "x" }).title).toBe("Člen · Důležité");
    expect(teloZminky({ kanal: "general", autorJmeno: "Eva", text: "x" }).title).toBe("Eva · Obecný");
  });

  it("private message has only the name on top", () => {
    expect(teloSoukrome({ autorJmeno: "Jan Novák", text: "Ahoj", klic: "k" })).toEqual({
      title: "Jan Novák",
      body: "Ahoj",
      url: "/chat?konverzace=k",
    });
    expect(teloSoukrome({ autorJmeno: "Jan Novák", text: " ", klic: "k" }).body).toBe("📎 Příloha");
  });
});

describe("reminder timing (Europe/Prague)", () => {
  it("fires from 17:00 Prague time", () => {
    // 15:59 UTC = 16:59 CET, 16:00 UTC = 17:00 CET in winter.
    expect(jeCasNaPripominku(new Date("2026-12-03T15:59:00Z"))).toBe(false);
    expect(jeCasNaPripominku(new Date("2026-12-03T16:00:00Z"))).toBe(true);
    // Summer: 15:00 UTC = 17:00 CEST.
    expect(jeCasNaPripominku(new Date("2026-07-01T15:00:00Z"))).toBe(true);
  });

  it("tomorrow follows the Prague date across month and year ends", () => {
    expect(zitrekVPraze(new Date("2026-12-03T16:00:00Z"))).toBe("2026-12-04");
    expect(zitrekVPraze(new Date("2026-11-30T20:00:00Z"))).toBe("2026-12-01");
    // 23:30 UTC on 31 Dec is already 1 Jan in Prague.
    expect(zitrekVPraze(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-02");
  });
});

describe("push wiring", () => {
  const vypravy = readFileSync("server/src/vypravy-routes.ts", "utf8");
  const diskuze = readFileSync("server/src/diskuze-routes.ts", "utf8");

  it("is fired after the response, never awaited before it", () => {
    expect(diskuze).not.toMatch(/await oznameZminky|await oznameSoukromou/);
    expect(vypravy).not.toMatch(/await oznam(NovouVypravu|ZmenuVypravy|ZruseniVypravy|Odhlaseni)/);
    expect(vypravy).toContain("void oznamPrihlaseniOrganizatorovi(");
    expect(vypravy).toContain("void oznamOdhlaseni(");
  });

  it("reads participants before the cascading delete", () => {
    expect(vypravy.indexOf("idPrihlasenych(id)")).toBeLessThan(vypravy.indexOf("smazVypravu(db, id)"));
  });
});
