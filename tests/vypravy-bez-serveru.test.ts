/** Výpadek serveru nesmí ukázat starý seznam zabalený při buildu. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VYPRAVA = {
  id: "abc",
  nazev: "Šumava",
  datum: "2099-06-12",
  datumDo: null,
  sraz: "Praha hl. n. 7:30",
  popis: "",
  trasaOdkaz: "",
  kapacita: { prihlaseno: 0, celkem: 10 },
  stav: "volno",
};

async function cerstvyModul(): Promise<typeof import("../src/lib/expeditions-api")> {
  vi.resetModules();
  return import("../src/lib/expeditions-api");
}

function seznam(): Promise<Response> {
  return Promise.resolve(Response.json({ expedice: [VYPRAVA] }));
}

beforeEach(() => {
  vi.stubEnv("VITE_API_BASE_URL", "https://api.test");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("výpravy, když server neodpovídá", () => {
  it("bez dřívějšího načtení je seznam prázdný a nese chybu", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("offline"))));
    const { getExpeditions, getExpeditionsSync } = await cerstvyModul();
    expect(await getExpeditions()).toMatchObject({ data: [], errorCode: "BACKEND_NEDOSTUPNY" });
    expect(getExpeditionsSync().data).toEqual([]);
  });

  it("jinak platí poslední celý seznam, filtrovaný ho nepřepíše", async () => {
    const mock = vi.fn(seznam);
    vi.stubGlobal("fetch", mock);
    const { getExpeditions, getExpeditionsSync } = await cerstvyModul();
    await getExpeditions({ stav: "proběhlá" });
    expect(getExpeditionsSync().data).toEqual([]);
    await getExpeditions();
    expect(mock).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ credentials: "include" }),
    );
    mock.mockImplementation(() => Promise.resolve(new Response(null, { status: 500 })));
    const poVypadku = await getExpeditions();
    expect(poVypadku.source).not.toBe("db");
    expect(poVypadku.data.map((v) => v.id)).toEqual(["abc"]);
  });

  it("demo bez adresy serveru dál jede ze snapshotu", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "");
    const { getExpeditionsSync } = await cerstvyModul();
    expect(getExpeditionsSync().data.length).toBeGreaterThan(0);
  });
});
