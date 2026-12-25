/**
 * Paging of message threads: query parsing and the SQL each page sends.
 * The database is a drizzle proxy, so real queries are built without Postgres.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pg-proxy";
import { skupinaZpravy } from "../drizzle/schema/chat_skupiny";
import { soukromeZpravy } from "../drizzle/schema/soukrome_zpravy";
import type { Db } from "../server/src/db";
import {
  ctiStrankuCelehoVlakna,
  ctiStrankuZprav,
  nactiStrankuZprav,
} from "../server/src/strankovani-zprav";
import { getSkupinaZpravy, getSoukromeZpravy } from "../src/lib/diskuze-api";

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Columns of soukrome_zpravy in schema order. */
const radek = (n: number): unknown[] => [
  id(n), "klic", null, "Anna", `zpráva ${n}`, `2026-12-01 10:00:${String(n).padStart(2, "0")}.123456+00`, null, null, null,
];

function falesnaDb(odpovedi: unknown[][][]): { db: Db; dotazy: { sql: string; params: unknown[] }[] } {
  const dotazy: { sql: string; params: unknown[] }[] = [];
  const db = drizzle(async (sql, params) => {
    dotazy.push({ sql, params });
    return { rows: odpovedi.shift() ?? [] };
  });
  return { db: db as unknown as Db, dotazy };
}

const filtr = eq(soukromeZpravy.klic, "klic");

describe("ctiStrankuZprav", () => {
  it("výchozí stránka má 50 zpráv od začátku", () => {
    expect(ctiStrankuZprav({})).toEqual({ ok: true, stranka: { limit: 50, cursor: null, konec: false } });
  });

  it("odmítne limit mimo 1 až 100 a kurzor, který není text", () => {
    for (const limit of ["0", "101", "1.5", "abc", ["5"]]) {
      expect(ctiStrankuZprav({ limit }).ok).toBe(false);
    }
    expect(ctiStrankuZprav({ cursor: ["a", "b"] }).ok).toBe(false);
  });

  it("starý klient bez parametrů dostane nejnovějších 100, ne nejstarší", () => {
    expect(ctiStrankuCelehoVlakna({ klic: "x" })).toEqual({
      ok: true,
      stranka: { limit: 100, cursor: null, konec: true },
    });
    expect(ctiStrankuCelehoVlakna({ limit: "20" })).toEqual({
      ok: true,
      stranka: { limit: 20, cursor: null, konec: false },
    });
  });
});

describe("nactiStrankuZprav", () => {
  it("konec vlákna: limit jde do SQL, pořadí ASC, kurzor je nejstarší zpráva stránky", async () => {
    const { db, dotazy } = falesnaDb([[radek(5), radek(4), radek(3)]]);
    const stranka = await nactiStrankuZprav(db, soukromeZpravy, filtr, { limit: 2, cursor: null, konec: true });
    expect(stranka.radky.map((r) => r.text)).toEqual(["zpráva 4", "zpráva 5"]);
    expect(stranka.nextCursor).toBe(id(4));
    expect(dotazy).toHaveLength(1);
    expect(dotazy[0]?.sql).toMatch(/order by .*"created_at" desc, .*"id" desc limit/);
    expect(dotazy[0]?.params).toEqual(["klic", 3]);
  });

  it("starší stránka hledá před kurzorem a na začátku vlákna končí", async () => {
    const { db, dotazy } = falesnaDb([[[id(4)]], [radek(3), radek(2)]]);
    const stranka = await nactiStrankuZprav(db, soukromeZpravy, filtr, { limit: 2, cursor: id(4), konec: true });
    expect(stranka.radky.map((r) => r.text)).toEqual(["zpráva 2", "zpráva 3"]);
    expect(stranka.nextCursor).toBeNull();
    expect(dotazy[1]?.sql).toContain(
      '("soukrome_zpravy"."created_at", "soukrome_zpravy"."id") < (SELECT k.created_at, k.id FROM "soukrome_zpravy" k WHERE k.id = $2)',
    );
  });

  it("dopředu pokračuje za kurzorem a drží se vlákna", async () => {
    const { db, dotazy } = falesnaDb([[[id(1)]], []]);
    await nactiStrankuZprav(db, skupinaZpravy, eq(skupinaZpravy.skupinaId, id(9)), {
      limit: 2,
      cursor: id(1),
      konec: false,
    });
    expect(dotazy[0]?.params).toEqual([id(9), id(1), 1]);
    expect(dotazy[1]?.sql).toContain('"skupina_zpravy"."skupina_id" = $1');
    expect(dotazy[1]?.sql).toContain("> (SELECT k.created_at");
    expect(dotazy[1]?.sql).toMatch(/"created_at" asc, .*"id" asc/);
  });

  it("neznámý kurzor cestou ke starším nevrátí znovu konec vlákna", async () => {
    const { db } = falesnaDb([[]]);
    expect(
      await nactiStrankuZprav(db, soukromeZpravy, filtr, { limit: 2, cursor: id(77), konec: true }),
    ).toEqual({ radky: [], nextCursor: null });
  });
});

describe("klient posílá stránkování", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("soukromá i skupinová vlákna nesou limit, kurzor a tail", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test");
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ zpravy: [], nextCursor: null })));
    vi.stubGlobal("fetch", fetchMock);
    await getSoukromeZpravy("soukrome:a:b", { limit: 100, tail: true, cursor: "z1" });
    await getSkupinaZpravy("s1", { limit: 100, tail: true });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "http://api.test/api/diskuze/soukrome?limit=100&cursor=z1&tail=1&klic=soukrome%3Aa%3Ab",
      "http://api.test/api/diskuze/skupiny/s1/zpravy?limit=100&tail=1",
    ]);
  });
});
