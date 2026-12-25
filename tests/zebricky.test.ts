/**
 * tests/zebricky.test.ts — Krok 5 Fáze 4: žebříček přihlášených (účast > km).
 *
 * Kontrakt (aditivně nad §15, nic se nepřejmenovává):
 * - GET /api/zebricky?obdobi=celkem|YYYY — USER (bez session → 401),
 *   řazení `ucastnil_se DESC, km DESC`, tie-break `jmeno ASC`
 *   (deterministické pořadí), `LIMIT 50`, bez PII kromě `jmeno`
 *   (žádný e-mail / telefon / secrety).
 * - Filtr roku počítá jen výpravy daného roku (rozsah datum od–do).
 * - Stránka je za RequireAuth; anonym na ni nevidí CTA.
 * - Výkon: jeden GROUP BY dotaz + index
 *   `participants(status, user_id)` a `expeditions(datum)` —
 *   EXPLAIN bez seq-scanu na 1000+ participants.
 * Bez DB a bez HTTP — čistě hranice, agregace a fallbacky.
 * Strict TS, žádný `any`.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PRISTUP_ZEBRICKY,
  ZEBRICKY_PATH,
  ZEBRICKY_TRASY_PATH,
  jeZebrickyOdpoved,
  zebrickyListUrl,
} from "../src/shared/api-types";
import { getZebricek } from "../src/lib/zebricky-api";

function dobryRadek(
  prepis: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    userId: "00000000-0000-4000-8000-000000000001",
    jmeno: "Anna Nováková",
    vypravy: 3,
    km: 42.5,
    ...prepis,
  };
}

function dobraOdpoved(): Record<string, unknown> {
  return {
    zebricky: [
      dobryRadek(),
      dobryRadek({
        userId: "00000000-0000-4000-8000-000000000002",
        jmeno: "Cyril Nový",
        vypravy: 2,
        km: 50,
      }),
    ],
    obdobi: "celkem",
  };
}

describe("kontrakt žebříčku (aditivně nad §15)", () => {
  it("cesta je plural /api/zebricky", () => {
    expect(ZEBRICKY_PATH).toBe("/api/zebricky");
  });

  it("URL staví ?obdobi (celkem i rok)", () => {
    expect(zebrickyListUrl({})).toBe("/api/zebricky");
    expect(zebrickyListUrl({ obdobi: "celkem" })).toBe(
      "/api/zebricky?obdobi=celkem",
    );
    expect(zebrickyListUrl({ obdobi: "2026" })).toBe(
      "/api/zebricky?obdobi=2026",
    );
  });
});

describe("jeZebrickyOdpoved (bez PII kromě jmeno)", () => {
  it("platná odpověď projde", () => {
    expect(jeZebrickyOdpoved(dobraOdpoved())).toBe(true);
  });

  it("prázdný žebříček je platný (nový klub)", () => {
    expect(jeZebrickyOdpoved({ zebricky: [], obdobi: "celkem" })).toBe(true);
  });

  it("řádek s e-mailem neprojde (PII zákaz)", () => {
    expect(
      jeZebrickyOdpoved({
        zebricky: [{ ...dobryRadek(), email: "anna@example.cz" }],
        obdobi: "celkem",
      }),
    ).toBe(false);
  });

  it("řádek se secretem neprojde", () => {
    expect(
      jeZebrickyOdpoved({
        zebricky: [{ ...dobryRadek(), access_token: "tajne" }],
        obdobi: "celkem",
      }),
    ).toBe(false);
  });

  it("záporné vypravy neprojdou", () => {
    expect(
      jeZebrickyOdpoved({
        zebricky: [{ ...dobryRadek(), vypravy: -1 }],
        obdobi: "celkem",
      }),
    ).toBe(false);
  });

  it("ne-seznam neprojde", () => {
    expect(
      jeZebrickyOdpoved({ zebricky: null, obdobi: "celkem" }),
    ).toBe(false);
  });
});

describe("getZebricek — klient bez HTTP (mock fetch)", () => {
  const API_ZAKLAD = "https://api.test";

  function odpovedJson(telo: unknown, status: number): Response {
    return new Response(JSON.stringify(telo), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }

  beforeEach(() => {
    vi.stubEnv("VITE_API_BASE_URL", API_ZAKLAD);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  function mockFetch(odpoved: Response): void {
    const mock: typeof fetch = () => Promise.resolve(odpoved);
    vi.stubGlobal("fetch", mock);
  }

  function mockFetchOffline(): void {
    const mock: typeof fetch = () => Promise.reject(new Error("offline"));
    vi.stubGlobal("fetch", mock);
  }

  it("200 vrátí žebříček z DB (source=db, nikdy nevyhazuje)", async () => {
    mockFetch(odpovedJson(dobraOdpoved(), 200));
    const vysledek = await getZebricek("celkem");
    expect(vysledek.source).toBe("db");
    expect(vysledek.data.zebricky.length).toBe(2);
    expect(vysledek.data.zebricky[0]?.jmeno).toBe("Anna Nováková");
    expect(vysledek.errorCode).toBeUndefined();
  });

  it("offline → fallback [] + BACKEND_NEDOSTUPNY", async () => {
    mockFetchOffline();
    const vysledek = await getZebricek("celkem");
    expect(vysledek.source).toBe("fallback");
    expect(vysledek.data.zebricky).toEqual([]);
    expect(vysledek.errorCode).toBe("BACKEND_NEDOSTUPNY");
  });

  it("nevalidní tvar → fallback [] + BACKEND_CHYBA", async () => {
    mockFetch(odpovedJson({ neco: "rozbité" }, 200));
    const vysledek = await getZebricek("celkem");
    expect(vysledek.source).toBe("fallback");
    expect(vysledek.data.zebricky).toEqual([]);
    expect(vysledek.errorCode).toBe("BACKEND_CHYBA");
  });
});

describe("route GET /api/zebricky (USER, jeden GROUP BY, LIMIT 50)", () => {
  function cti(soubor: string): string {
    return readFileSync(soubor, "utf8");
  }

  function okoliZebricky(): string {
    const obsah = cti("server/src/statistiky-routes.ts");
    const pozice = obsah.indexOf("/api/zebricky");
    expect(pozice).toBeGreaterThan(-1);
    return obsah.slice(Math.max(0, pozice - 1000), pozice + 6000);
  }

  it("route existuje a vyžaduje přihlášení (bez admin guardu)", () => {
    const okoli = okoliZebricky();
    expect(okoli).toContain("vyzadujPrihlaseni");
    expect(okoli).not.toContain("vyzadujAdmina");
    expect(PRISTUP_ZEBRICKY[ZEBRICKY_PATH]).toBe("USER");
    expect(PRISTUP_ZEBRICKY[ZEBRICKY_TRASY_PATH]).toBe("USER");
  });

  it("agreguje jen ucastnil_se jedním GROUP BY (bez N+1)", () => {
    const okoli = okoliZebricky();
    expect(okoli).toContain("ucastnil_se");
    expect(okoli).toContain("GROUP BY");
    expect(okoli).not.toContain("spocitejUcastniky");
  });

  it("řadí vypravy DESC, km DESC, jmeno ASC s LIMIT 50", () => {
    const okoli = okoliZebricky();
    expect(okoli).toContain("LIMIT 50");
    expect(okoli).toContain("vypravy");
    expect(okoli).toContain("DESC");
    expect(okoli).toContain("ASC");
  });

  it("filtr roku omezuje rozsahem data (jen výpravy daného roku)", () => {
    const okoli = okoliZebricky();
    expect(okoli).toContain("obdobi");
    expect(okoli).toContain("datum");
  });

  it("nevalidní obdobi → 422 VALIDATION_ERROR", () => {
    const okoli = okoliZebricky();
    expect(okoli).toContain("VALIDATION_ERROR");
  });
});

describe("výkon: index pro žebříček (bez seq-scanu na 1000+ participants)", () => {
  function cti(soubor: string): string {
    return readFileSync(soubor, "utf8");
  }

  it("migrace má složený index participants(status, user_id)", () => {
    const obsah = cti("drizzle/migrations/0008_zebricky_index.sql");
    expect(obsah).toContain("participants");
    expect(obsah).toContain("status");
    expect(obsah).toContain("user_id");
    expect(obsah).toContain("CREATE INDEX IF NOT EXISTS");
  });

  it("migrace má index expeditions(datum) pro filtr roku", () => {
    const obsah = cti("drizzle/migrations/0008_zebricky_index.sql");
    expect(obsah).toContain("expeditions");
    expect(obsah).toContain("datum");
  });
});

describe("ZebrickyPage (seznam + filtr období + zvýraznění sebe + CTA)", () => {
  function cti(soubor: string): string {
    return readFileSync(soubor, "utf8");
  }

  it("trasy v postranním sloupci berou všechny uskutečněné výpravy, ne jen docházku", () => {
    const stranka = cti("src/pages/ZebrickyPage.tsx");
    expect(stranka).toContain("ZebrickyPostranni");
    const mapa = cti("src/components/zebricky/ZebrickyPostranni.tsx");
    expect(mapa).toContain("getTrasyZebricku");
    const server = cti("server/src/statistiky-routes.ts");
    expect(server).toContain('app.get("/api/zebricky/trasy"');
    const trasy = server.slice(server.indexOf('app.get("/api/zebricky/trasy"'));
    expect(trasy.slice(0, 400)).toContain("vyzadujPrihlaseni");
    expect(server).toContain('eq(expeditions.stav, "proběhlá")');
  });

  it("seznam pořadí s popiskem pro čtečky", () => {
    const obsah = cti("src/pages/ZebrickyPage.tsx");
    expect(obsah).toContain("<SeznamKarta");
    expect(obsah).toContain("Žebříček členů podle účasti a kilometrů");
    expect(obsah).toContain("index + 1");
    expect(obsah).toContain("getZebricek");
  });

  it("filtr období (celkem + rok) volá API s obdobi", () => {
    const obsah = cti("src/pages/ZebrickyPage.tsx");
    expect(obsah).toContain("obdobi");
    expect(obsah).toContain("celkem");
    expect(obsah).toContain("setObdobi");
  });

  it("zvýrazní přihlášeného (aria-current přes ariaCurrent)", () => {
    const obsah = cti("src/pages/ZebrickyPage.tsx");
    expect(obsah).toContain("ariaCurrent={jsemJa");
    expect(cti("src/components/SeznamKarta.tsx")).toContain("aria-current={ariaCurrent}");
    expect(obsah).toContain("user");
  });

  it("stránka je za RequireAuth a anonym na ni nevidí CTA", () => {
    const app = cti("src/App.tsx");
    const pozice = app.indexOf('path="/zebricky"');
    expect(pozice).toBeGreaterThan(-1);
    const okoli = app.slice(pozice, pozice + 280);
    expect(okoli).toContain("<RequireAuth");
    expect(okoli).toContain("<ZebrickyPage />");
    const obsah = cti("src/pages/ZebrickyPage.tsx");
    expect(obsah).not.toContain("zebricky-prihlaseni");
    expect(obsah).not.toContain('to="/login"');
  });

  it("stav načítání přes role=status, žádné PII ani secrety", () => {
    const obsah = cti("src/pages/ZebrickyPage.tsx");
    expect(obsah).toContain("<PrazdnyStav");
    expect(cti("src/components/PrazdnyStav.tsx")).toContain('role="status"');
    expect(obsah).not.toContain("access_token");
    expect(obsah.toLowerCase()).not.toContain("client_secret");
    expect(obsah).not.toContain("email");
  });
});

describe("klientský bundle nikdy nenese SECRET (aditivně)", () => {
  function cti(soubor: string): string {
    return readFileSync(soubor, "utf8");
  }

  it("src/lib/zebricky-api.ts nese jen VITE_* (žádný secret)", () => {
    const obsah = cti("src/lib/zebricky-api.ts");
    expect(obsah).not.toContain("DATABASE_URL");
    expect(obsah.toLowerCase()).not.toContain("access_token");
    expect(obsah.toLowerCase()).not.toContain("refresh_token");
    expect(obsah.toLowerCase()).not.toContain("client_secret");
    expect(obsah).toContain('credentials: "include"');
  });
});
