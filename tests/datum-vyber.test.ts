import { describe, expect, it } from "vitest";
import { mesicMimoRozsah, nazevMesiceKratce, rokMimoRozsah, strankaLet } from "../src/lib/datum-vyber";

describe("výběr měsíce a roku v kalendáři", () => {
  it("měsíc je mimo rozsah jen celý", () => {
    expect(mesicMimoRozsah(2026, 12, undefined, "2026-12-02")).toBe(false);
    expect(mesicMimoRozsah(2027, 1, undefined, "2026-12-02")).toBe(true);
    expect(mesicMimoRozsah(1899, 12, "1900-01-01")).toBe(true);
    expect(mesicMimoRozsah(1900, 1, "1900-01-15")).toBe(false);
    expect(mesicMimoRozsah(2026, 2, "", "")).toBe(false);
  });

  it("rok je mimo rozsah podle roku hranice", () => {
    expect(rokMimoRozsah(2027, undefined, "2026-12-02")).toBe(true);
    expect(rokMimoRozsah(2026, undefined, "2026-12-02")).toBe(false);
    expect(rokMimoRozsah(1899, "1900-01-01")).toBe(true);
  });

  it("stránka let má 12 roků a začíná násobkem 12", () => {
    expect(strankaLet(2026)).toEqual([2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027]);
    expect(strankaLet(2028)[0]).toBe(2028);
  });

  it("název měsíce začíná velkým písmenem", () => {
    expect(nazevMesiceKratce(12)).toBe("Prosinec");
    expect(nazevMesiceKratce(1)).toBe("Leden");
  });
});
