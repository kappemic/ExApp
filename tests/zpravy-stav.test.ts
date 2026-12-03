import { describe, expect, it } from "vitest";
import { zpravy } from "../drizzle/schema/zpravy";
import { skryteZpravy } from "../drizzle/schema/skryte_zpravy";
import type { ApiZprava } from "../src/shared/api-types";
import type { Db } from "../server/src/db";
import { ctiOdpovedNaId, doplnStavZprav, jeUuidZpravy } from "../server/src/zpravy-stav";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const UZIVATEL = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function radek(id: string, castecne: Partial<typeof zpravy.$inferSelect> = {}): typeof zpravy.$inferSelect {
  return {
    id,
    kanal: "general",
    expediceId: null,
    autorId: UZIVATEL,
    autorJmeno: "Eva",
    text: `text ${id.slice(0, 1)}`,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    smazanoAt: null,
    odpovedNaId: null,
    upravenoAt: null,
    ...castecne,
  } as typeof zpravy.$inferSelect;
}

/** Answers every select by table; the code under test filters by id itself. */
function falesnaDb(tabulky: Map<unknown, unknown[]>): Db {
  const db = {
    select: () => ({
      from: (tabulka: unknown) => ({
        where: () => Promise.resolve(tabulky.get(tabulka) ?? []),
      }),
    }),
  };
  return db as unknown as Db;
}

function api(id: string): ApiZprava {
  return {
    id,
    expeditionId: null,
    autorId: UZIVATEL,
    authorName: "Eva",
    channel: "general",
    text: `text ${id.slice(0, 1)}`,
    prilohy: [{ id: "p", nazev: "f.jpg", contentType: "image/jpeg", velikost: 1, jeObrazek: true }],
    createdAt: "2026-12-01T10:00:00.000Z",
  } as ApiZprava;
}

describe("doplnStavZprav", () => {
  it("skryje zprávy smazané u mě, z cizích smazaných udělá náhrobek a doplní citaci a úpravu", async () => {
    const upraveno = new Date("2026-12-01T11:00:00Z");
    const db = falesnaDb(
      new Map<unknown, unknown[]>([
        [
          zpravy,
          [
            radek(A),
            radek(B, { smazanoAt: new Date() }),
            radek(C, { odpovedNaId: A, upravenoAt: upraveno }),
            radek(D, { odpovedNaId: B }),
          ],
        ],
        [skryteZpravy, [{ zpravaId: A }]],
      ]),
    );
    const vysledek = await doplnStavZprav(db, "zprava", [api(A), api(B), api(C), api(D)], UZIVATEL);
    expect(vysledek.map((z) => z.id)).toEqual([B, C, D]);
    expect(vysledek[0]).toMatchObject({ text: "", prilohy: [], smazana: true });
    expect(vysledek[1]?.upravenoAt).toBe(upraveno.toISOString());
    expect(vysledek[1]?.odpovedNa).toEqual({ id: A, authorName: "Eva", text: "text a", smazana: false });
    expect(vysledek[2]?.odpovedNa).toEqual({ id: B, authorName: "Eva", text: "", smazana: true });
  });

  it("anonym nic skrytého nemá a prázdná stránka zůstane prázdná", async () => {
    const db = falesnaDb(new Map<unknown, unknown[]>([[zpravy, [radek(A)]], [skryteZpravy, [{ zpravaId: A }]]]));
    expect((await doplnStavZprav(db, "zprava", [api(A)], null)).map((z) => z.id)).toEqual([A]);
    expect(await doplnStavZprav(db, "zprava", [], UZIVATEL)).toEqual([]);
  });
});

describe("odpověď v těle zprávy", () => {
  it("čte odpovedNaId z JSON i multipartu, jinak prázdné", () => {
    expect(ctiOdpovedNaId({ ok: true, zdroj: "json", telo: { odpovedNaId: ` ${A} ` } })).toBe(A);
    expect(ctiOdpovedNaId({ ok: true, zdroj: "json", telo: { odpovedNaId: 5 } })).toBe("");
    expect(ctiOdpovedNaId({ ok: true, zdroj: "json", telo: null })).toBe("");
    expect(ctiOdpovedNaId({ ok: false, hlaska: "x", chyby: {} })).toBe("");
  });

  it("uuid zprávy pozná jen platný tvar", () => {
    expect(jeUuidZpravy(A)).toBe(true);
    expect(jeUuidZpravy("optimistic-1")).toBe(false);
  });
});
