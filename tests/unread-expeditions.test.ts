/**
 * Společné pro tečky nepřečtených: označení vlákna za přečtené a intervaly pollingu.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MIN_UNREAD_POLLING_MS,
  VYCHOZI_UNREAD_POLLING_MS,
  oznacVlaknoJakoPrectene,
} from "../src/hooks/useUnreadExpeditions";

const ADRESAR_TESTU: string = dirname(fileURLToPath(import.meta.url));
const API_ZAKLAD = "https://api.test";

function ctiZdroj(relativniCesta: string): string {
  return readFileSync(join(ADRESAR_TESTU, "..", relativniCesta), "utf8");
}

function odpovedJson(telo: unknown, status: number): Response {
  return new Response(JSON.stringify(telo), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** In-memory localStorage pro node prostředí (vitest bez DOM). */
function stubPametoveUloziste(): Map<string, string> {
  const obchod = new Map<string, string>();
  const stub: Storage = {
    get length(): number {
      return obchod.size;
    },
    clear: (): void => {
      obchod.clear();
    },
    getItem: (klic: string): string | null => obchod.get(klic) ?? null,
    key: (index: number): string | null =>
      Array.from(obchod.keys())[index] ?? null,
    removeItem: (klic: string): void => {
      obchod.delete(klic);
    },
    setItem: (klic: string, hodnota: string): void => {
      obchod.set(klic, hodnota);
    },
  };
  vi.stubGlobal("localStorage", stub);
  return obchod;
}

beforeEach(() => {
  vi.stubEnv("VITE_API_BASE_URL", API_ZAKLAD);
  stubPametoveUloziste();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("oznacVlaknoJakoPrectene — helper pro DiskuzeBox (visible + po send)", () => {
  it("200 → true, volá POST read bez těla s časem", async () => {
    let zachycenaUrl = "";
    let zachycenaMetoda = "";
    const mock: typeof fetch = (
      vstup: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1],
    ) => {
      zachycenaUrl = String(vstup);
      const metoda: unknown = (init as { method?: unknown } | undefined)?.method;
      zachycenaMetoda = typeof metoda === "string" ? metoda : "";
      return Promise.resolve(
        odpovedJson({ lastReadAt: "2026-10-14T10:05:00.000Z" }, 200),
      );
    };
    vi.stubGlobal("fetch", mock);
    const vysledek: boolean = await oznacVlaknoJakoPrectene("abc");
    expect(vysledek).toBe(true);
    expect(zachycenaUrl).toBe(`${API_ZAKLAD}/api/expeditions/abc/discussion/read`);
    expect(zachycenaMetoda).toBe("POST");
  });

  it("401 → false (tečka zůstává, server je pravda)", async () => {
    const mock: typeof fetch = () =>
      Promise.resolve(
        odpovedJson(
          {
            error: {
              code: "NEPRIHLASEN",
              message: "Nejsi přihlášený. Přihlas se a zkus to znovu.",
            },
          },
          401,
        ),
      );
    vi.stubGlobal("fetch", mock);
    await expect(oznacVlaknoJakoPrectene("abc")).resolves.toBe(false);
  });

  it("prázdné id nevolá fetch a vrací false", async () => {
    const volani = vi.fn();
    vi.stubGlobal("fetch", volani);
    await expect(oznacVlaknoJakoPrectene("   ")).resolves.toBe(false);
    expect(volani).not.toHaveBeenCalled();
  });

  it("offline → false s českou hláškou uvnitř (žádný pád)", async () => {
    const mock: typeof fetch = () => Promise.reject(new Error("offline"));
    vi.stubGlobal("fetch", mock);
    await expect(oznacVlaknoJakoPrectene("abc")).resolves.toBe(false);
  });
});

describe("hook zdroj-kontrakt — polling nezahlcuje API", () => {
  const zdroj: string = ctiZdroj("src/hooks/useUnreadExpeditions.ts");

  it("výchozí polling je 30 s, minimum 10 s (ochrana API)", () => {
    expect(VYCHOZI_UNREAD_POLLING_MS).toBe(30_000);
    expect(MIN_UNREAD_POLLING_MS).toBe(10_000);
  });

  it("zapisuje read přes diskuze-api (žádný vlastní fetch)", () => {
    expect(zdroj).toContain("markAsRead");
    expect(zdroj).not.toContain("fetch(");
  });

  it("zdroj neobsahuje zakázaný typ ani secrety", () => {
    const zakazanyTyp: string = ["as", "any"].join(" ");
    expect(zdroj).not.toMatch(/:\s*any\b/);
    expect(zdroj).not.toContain(zakazanyTyp);
    for (const slovo of ["client_secret", "passwordHash", "access_token", "refresh_token"]) {
      expect(zdroj).not.toContain(slovo);
    }
  });

  it("test neobsahuje zakázaný typ any", () => {
    const obsah: string = ctiZdroj("tests/unread-expeditions.test.ts");
    const zakazanyTyp: string = ["as", "any"].join(" ");
    expect(obsah).not.toMatch(/:\s*any\b/);
    expect(obsah).not.toContain(zakazanyTyp);
  });
});
