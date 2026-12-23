import { describe, expect, it } from "vitest";
import { duvodOdmitnuti, normalizujVapidSubject } from "../server/src/push-texty";
import { jeIosZarizeni, maStejnyKlic } from "../src/lib/push-odber";

describe("normalizujVapidSubject", () => {
  it("doplní mailto: k holému e-mailu", () => {
    expect(normalizujVapidSubject(" klub@example.cz ")).toBe("mailto:klub@example.cz");
  });

  it("doplní https:// k holé doméně a platné hodnoty nechá být", () => {
    expect(normalizujVapidSubject("example.cz")).toBe("https://example.cz");
    expect(normalizujVapidSubject("mailto:klub@example.cz")).toBe("mailto:klub@example.cz");
    expect(normalizujVapidSubject("https://example.cz")).toBe("https://example.cz");
    expect(normalizujVapidSubject("  ")).toBe("");
  });
});

describe("Apple", () => {
  it("odstraní z kontaktu znaky, kvůli kterým Apple odmítne podpis", () => {
    for (const zapis of ["mailto: klub@example.cz", "mailto:<klub@example.cz>", '"mailto:klub@example.cz"', "<klub@example.cz>"]) {
      expect(normalizujVapidSubject(zapis)).toBe("mailto:klub@example.cz");
    }
  });

  it("vytáhne jen kód důvodu", () => {
    expect(duvodOdmitnuti('{"reason":"BadJwtToken"}')).toBe("BadJwtToken");
    expect(duvodOdmitnuti("https://web.push.apple.com/tajne")).toBeNull();
    expect(duvodOdmitnuti(undefined)).toBeNull();
  });

  it("pozná iPhone i iPad, který se hlásí jako Mac", () => {
    expect(jeIosZarizeni("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe(true);
    expect(jeIosZarizeni("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(jeIosZarizeni("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
    expect(jeIosZarizeni("Mozilla/5.0 (Linux; Android 15)", 5)).toBe(false);
  });
});

describe("maStejnyKlic", () => {
  const klic = new Uint8Array([1, 2, 3]);

  it("pozná odběr se starým klíčem", () => {
    expect(maStejnyKlic(new Uint8Array([1, 2, 3]).buffer, klic)).toBe(true);
    expect(maStejnyKlic(new Uint8Array([1, 2, 4]).buffer, klic)).toBe(false);
    expect(maStejnyKlic(new Uint8Array([1, 2]).buffer, klic)).toBe(false);
  });

  it("bez klíče v prohlížeči odběr neruší", () => {
    expect(maStejnyKlic(null, klic)).toBe(true);
  });
});
