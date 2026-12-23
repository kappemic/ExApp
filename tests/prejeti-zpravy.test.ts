import { describe, expect, it } from "vitest";
import { jePrejeti, MAX_PREJETI_PX, posunPrejeti, PRAH_PREJETI_PX } from "../src/hooks/usePrejetiZpravy";

const OBA = { doprava: true, doleva: true };

describe("přejetí po zprávě", () => {
  it("krátký pohyb ještě nic neznamená, svislý je posouvání", () => {
    expect(jePrejeti(5, 3, OBA)).toBeNull();
    expect(jePrejeti(12, 40, OBA)).toBe(false);
    expect(jePrejeti(20, 18, OBA)).toBe(false);
    expect(jePrejeti(20, 4, OBA)).toBe(true);
  });

  it("směr bez akce se nehne", () => {
    expect(jePrejeti(-20, 2, { doprava: true, doleva: false })).toBe(false);
    expect(jePrejeti(20, 2, { doprava: false, doleva: true })).toBe(false);
  });

  it("řádek jde za prstem k prahu, pak klade odpor a má strop", () => {
    expect(posunPrejeti(30)).toBe(30);
    expect(posunPrejeti(-PRAH_PREJETI_PX)).toBe(-PRAH_PREJETI_PX);
    expect(posunPrejeti(PRAH_PREJETI_PX + 20)).toBeCloseTo(PRAH_PREJETI_PX + 6);
    expect(posunPrejeti(-500)).toBe(-MAX_PREJETI_PX);
  });
});
