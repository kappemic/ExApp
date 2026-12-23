import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jeKlavesniceOtevrena } from "../src/lib/klavesnice";

describe("jeKlavesniceOtevrena", () => {
  const plna = { plnaVyska: 800, byla: false };

  it("otevře se jen při psaní a při velkém úbytku výšky", () => {
    expect(jeKlavesniceOtevrena({ ...plna, vyska: 480, pise: true })).toBe(true);
    expect(jeKlavesniceOtevrena({ ...plna, vyska: 480, pise: false })).toBe(false);
    // Adresní řádek prohlížeče.
    expect(jeKlavesniceOtevrena({ ...plna, vyska: 720, pise: true })).toBe(false);
  });

  it("po opuštění pole drží, dokud se výška nevrátí", () => {
    expect(jeKlavesniceOtevrena({ plnaVyska: 800, byla: true, vyska: 480, pise: false })).toBe(true);
    expect(jeKlavesniceOtevrena({ plnaVyska: 800, byla: true, vyska: 800, pise: true })).toBe(false);
  });
});

describe("spodní lišta a klávesnice", () => {
  it("stránka i chat berou místo pod sebou ze stejné proměnné", () => {
    for (const soubor of ["src/App.tsx", "src/pages/ChatPage.tsx"]) {
      expect(readFileSync(soubor, "utf8")).toContain("--spodni-lista");
    }
    expect(readFileSync("src/components/Navbar/Navbar.tsx", "utf8")).toContain('className="spodni-lista ');
  });
});
