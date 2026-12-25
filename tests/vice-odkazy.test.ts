/**
 * tests/vice-odkazy.test.ts — source contract for the More menu.
 * The invite-code link stays inside the admin branch.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Clenstvi, Funkce } from "../src/config/roles";
import { splnujeUroven, urovenProfilu } from "../src/shared/api-types";

const ADRESAR_TESTU: string = dirname(fileURLToPath(import.meta.url));

function ctiZdroj(relativniCesta: string): string {
  return readFileSync(join(ADRESAR_TESTU, "..", relativniCesta), "utf8");
}

describe("VicePage — pozvánkové kódy", () => {
  const zdroj: string = ctiZdroj("src/pages/VicePage.tsx");

  it("odkaz na /admin/kody je uvnitř podmínky admina", () => {
    const blok = zdroj.match(
      /\(isAdmin \|\| isSuperadmin\) \? \([\s\S]*?(?:to|odkaz)="\/admin\/kody"[\s\S]*?\) : null/,
    );
    expect(blok).not.toBeNull();
    const zbytek = zdroj.replace(blok![0], "");
    expect(zbytek).not.toContain('"/admin/kody"');
  });
});

describe("Nastavení jen pro radu, vedení a adminy", () => {
  it("stránka má guard a odkazy v obou nabídkách jsou za podmínkou", () => {
    expect(ctiZdroj("src/App.tsx")).toMatch(/path="\/nastaveni"\s+element=\{\s+<RequireAuth jenNastaveni>/);
    expect(ctiZdroj("src/pages/VicePage.tsx")).toMatch(/smiNastaveni \? <SeznamRadek odkaz="\/nastaveni"/);
    expect(ctiZdroj("src/components/Navbar/Navbar.tsx")).toMatch(/smiNastaveni \? \(\s+<MenuRadek ikona="settings"/);
  });

  it("úroveň rada splní rada, vedení a admin, člen a aktivní ne", () => {
    const smi = (clenstvi: Clenstvi, funkce: Funkce, isAdmin = false): boolean =>
      splnujeUroven(urovenProfilu({ clenstvi, funkce, isAdmin }), "rada");
    expect([smi("clen", null), smi("aktivni_clen", null)]).toEqual([false, false]);
    expect([smi("aktivni_clen", "rada"), smi("aktivni_clen", "vedeni"), smi("clen", null, true)]).toEqual([true, true, true]);
  });
});
