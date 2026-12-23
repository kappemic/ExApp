import { describe, expect, it } from "vitest";
import { normalizujVapidSubject } from "../server/src/push-texty";
import { maStejnyKlic } from "../src/lib/push-odber";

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
