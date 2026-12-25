import { describe, expect, it } from "vitest";
import { kalendarSchuzky, kalendarVypravy, prvniTerminDoKalendare } from "../src/lib/kalendar-soubor";

const TED = new Date("2026-12-25T10:00:00Z");

/** Soubor po řádcích, zalomené řádky spojené zpátky. */
function radky(obsah: string): string[] {
  return obsah.replace(/\r\n /g, "").split("\r\n");
}

const VYPRAVA = {
  id: "sumava",
  nazev: "Šumava",
  datum: "2027-02-27",
  datumDo: null as string | null,
  sraz: "Praha hl. n. 6:30",
  popis: "Teplé věci, svačina; pití",
};

const SCHUZKA = {
  id: "s1",
  nazev: "Schůzka klubu",
  cas: "15:30" as string | null,
  mistnost: "B12" as string | null,
  popis: "",
  opakovani: "tydenni" as const,
  vynecheneVyskyty: [] as string[],
};

describe("výprava v kalendáři", () => {
  it("jednodenní zabere jeden celý den a má stálé UID", () => {
    const { nazev, obsah } = kalendarVypravy(VYPRAVA, "https://x.cz/vypravy/sumava", TED);
    const vse = radky(obsah);
    expect(nazev).toBe("sumava.ics");
    expect(vse).toContain("UID:vyprava-sumava@exapp");
    expect(vse).toContain("DTSTART;VALUE=DATE:20270227");
    expect(vse).toContain("DTEND;VALUE=DATE:20270228");
    expect(vse).toContain("SUMMARY:Šumava · sraz 6:30");
    expect(vse).toContain("URL:https://x.cz/vypravy/sumava");
  });

  it("vícedenní končí den po posledním dni, i přes konec měsíce", () => {
    const { obsah } = kalendarVypravy({ ...VYPRAVA, datumDo: "2027-02-28" }, "", TED);
    expect(radky(obsah)).toContain("DTEND;VALUE=DATE:20270301");
  });

  it("escapuje text a žádný řádek nemá přes 75 bajtů", () => {
    const { obsah } = kalendarVypravy({ ...VYPRAVA, popis: `${"Žluťoučký kůň, ".repeat(20)}\nkonec` }, "", TED);
    for (const radek of obsah.split("\r\n")) {
      expect(new TextEncoder().encode(radek).length).toBeLessThanOrEqual(75);
    }
    const popis = radky(obsah).find((r) => r.startsWith("DESCRIPTION:")) ?? "";
    expect(popis).toContain("Žluťoučký kůň\\, ");
    expect(popis).toContain("\\nkonec");
    expect(obsah.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });
});

describe("schůzka v kalendáři", () => {
  it("týdenní se opakuje a vynechá jen zrušené termíny po začátku", () => {
    const vse = radky(
      kalendarSchuzky({ ...SCHUZKA, vynecheneVyskyty: ["2027-01-12", "2026-12-01"] }, "2027-01-05", "", TED).obsah,
    );
    expect(vse).toContain("DTSTART;TZID=Europe/Prague:20270105T153000");
    expect(vse).toContain("DTEND;TZID=Europe/Prague:20270105T163000");
    expect(vse).toContain("RRULE:FREQ=WEEKLY");
    expect(vse.filter((r) => r.startsWith("EXDATE"))).toEqual(["EXDATE;TZID=Europe/Prague:20270112T153000"]);
    expect(vse).toContain("BEGIN:VTIMEZONE");
    expect(vse).toContain("LOCATION:B12");
  });

  it("konec po půlnoci spadne do dalšího dne", () => {
    const { obsah } = kalendarSchuzky({ ...SCHUZKA, cas: "23:30", opakovani: "jednorazova" }, "2027-01-31", "", TED);
    expect(radky(obsah)).toContain("DTEND;TZID=Europe/Prague:20270201T003000");
    expect(obsah).not.toContain("FREQ=WEEKLY");
  });

  it("bez času je celodenní", () => {
    const vse = radky(kalendarSchuzky({ ...SCHUZKA, cas: null }, "2027-01-05", "", TED).obsah);
    expect(vse).toContain("DTSTART;VALUE=DATE:20270105");
    expect(vse).not.toContain("BEGIN:VTIMEZONE");
  });

  it("první termín: minulá jednorázová nic, týdenní přeskočí minulé i zrušené", () => {
    const jednou = { opakovani: "jednorazova" as const };
    expect(prvniTerminDoKalendare(jednou, "2026-12-24", "2026-12-25")).toBeNull();
    expect(prvniTerminDoKalendare(jednou, "2026-12-25", "2026-12-25")).toBe("2026-12-25");
    expect(
      prvniTerminDoKalendare({ opakovani: "tydenni", vynecheneVyskyty: ["2026-12-29"] }, "2026-12-15", "2026-12-25"),
    ).toBe("2027-01-05");
  });
});
