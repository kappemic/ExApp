/** Volby oznámení: skutečné funkce, routy i Drizzle, místo Postgresu dvě tabulky v paměti. */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prevedNaPolozky } from "../src/components/chat/ConversationList";
import { DRUHY_OZNAMENI } from "../src/shared/api-typy/volby-oznameni";
import { jeApiKonverzace, type ApiKonverzace } from "../src/shared/api-types";

const JA = "11111111-1111-4111-8111-111111111111";
const EVA = "22222222-2222-4222-8222-222222222222";
const JAN = "33333333-3333-4333-8333-333333333333";
const CHAT = `soukrome:${JA}:${EVA}`;
const CIZI = `soukrome:${EVA}:${JAN}`;

const stav = vi.hoisted(() => ({
  maTabulky: false,
  tabulky: {} as Record<string, [string, string][]>,
  db: null as unknown,
}));

vi.mock("../server/src/db", () => ({ getDb: () => stav.db }));
vi.mock("../server/src/auth", () => ({
  vyzadujPrihlaseni: (req: { uzivatel?: unknown }, _res: unknown, dal: () => void) => {
    req.uzivatel = { id: JA };
    dal();
  },
}));

const { nactiZtlumene, ponechZajemce } = await import("../server/src/volby-oznameni");
const { registrujVolbyOznameni } = await import("../server/src/volby-oznameni-routes");

/** Řádek je dvojice [user_id, druh nebo conversation_key]. */
const klient = {
  query(dotaz: { text: string } | string, p: unknown[] = []): Promise<{ rows: unknown[] }> {
    const text = typeof dotaz === "string" ? dotaz : dotaz.text;
    if (text.includes("to_regclass")) return Promise.resolve({ rows: [{ je: stav.maTabulky }] });
    if (text.includes('from "expeditions"')) return Promise.resolve({ rows: p[0] === "brdy" ? [["brdy"]] : [] });
    if (!stav.maTabulky) return Promise.reject(new Error("relation does not exist"));
    const nazev = /(?:from|into) "(\w+)"/.exec(text)?.[1] ?? "";
    const radky = (stav.tabulky[nazev] ??= []);
    if (text.startsWith("insert")) {
      const [kdo, co] = p as [string, string];
      if (!radky.some((r) => r[0] === kdo && r[1] === co)) radky.push([kdo, co]);
      return Promise.resolve({ rows: [] });
    }
    const hodnoty = (sloupec: string): unknown[] | null => {
      const m = new RegExp(`"${sloupec}" (?:= |in \\()([$\\d, ]+)`).exec(text.split(" where ")[1] ?? "");
      return m === null ? null : String(m[1]).split(",").map((i) => p[Number(i.trim().slice(1)) - 1]);
    };
    const kdo = hodnoty("user_id");
    const co = hodnoty("druh") ?? hodnoty("conversation_key");
    const sedi = (r: [string, string]): boolean => (kdo?.includes(r[0]) ?? true) && (co?.includes(r[1]) ?? true);
    if (text.startsWith("delete")) {
      stav.tabulky[nazev] = radky.filter((r) => !sedi(r));
      return Promise.resolve({ rows: [] });
    }
    const sloupec = text.startsWith('select "user_id"') ? 0 : 1;
    return Promise.resolve({ rows: radky.filter(sedi).map((r) => [r[sloupec]]) });
  },
};
stav.db = drizzle({ client: klient as never });
const db = stav.db as Parameters<typeof ponechZajemce>[0];

let server: Server;
let adresa = "";

beforeAll(async () => {
  // Před migrací. Musí proběhnout první, existenci tabulek si modul pamatuje.
  expect(await ponechZajemce(db, [JA, EVA], { druh: "zminky", konverzace: "general" })).toEqual([JA, EVA]);
  expect(await nactiZtlumene(db, JA)).toEqual(new Set());
  stav.maTabulky = true;
  const app = express();
  app.use(express.json());
  registrujVolbyOznameni(app);
  await new Promise<void>((hotovo) => {
    server = app.listen(0, "127.0.0.1", () => hotovo());
  });
  adresa = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(() => {
  server.close();
});
beforeEach(() => {
  stav.tabulky = {};
});

async function put(cesta: string, telo: unknown): Promise<{ status: number; telo: unknown }> {
  const odpoved = await fetch(`${adresa}${cesta}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(telo),
  });
  return { status: odpoved.status, telo: await odpoved.json() };
}
const VOLBY = "/api/oznameni/volby";
const ZTLUMENI = "/api/diskuze/konverzace/ztlumeni";

describe("komu se oznámení pošle", () => {
  it("bez voleb všem", async () => {
    for (const druh of DRUHY_OZNAMENI) {
      expect(await ponechZajemce(db, [JA, EVA], { druh })).toEqual([JA, EVA]);
    }
  });

  it("vypnutý druh platí jen pro svého člověka a jen pro sebe", async () => {
    await put(VOLBY, { druh: "schuzky", zapnuto: false });
    expect(await ponechZajemce(db, [JA, EVA], { druh: "schuzky" })).toEqual([EVA]);
    expect(await ponechZajemce(db, [JA, EVA], { druh: "zminky" })).toEqual([JA, EVA]);
  });

  it("ztlumená konverzace mlčí, ostatní ne", async () => {
    await put(ZTLUMENI, { key: "expedice:brdy", ztlumeno: true });
    expect(await ponechZajemce(db, [JA, EVA], { druh: "zminky", konverzace: "expedice:brdy" })).toEqual([EVA]);
    expect(await ponechZajemce(db, [JA, EVA], { druh: "zminky", konverzace: "general" })).toEqual([JA, EVA]);
    // Zrušení výpravy není zpráva z chatu, to přijde dál.
    expect(await ponechZajemce(db, [JA, EVA], { druh: "zmenyVyprav" })).toEqual([JA, EVA]);
  });

  it("zpráva náhradníkovi, že jede, přijde vždy", async () => {
    for (const druh of DRUHY_OZNAMENI) await put(VOLBY, { druh, zapnuto: false });
    expect(await ponechZajemce(db, [JA], { druh: "vzdy" })).toEqual([JA]);
  });
});

describe("ukládání voleb", () => {
  it("přepínač jde vypnout i zapnout, opakování nevadí", async () => {
    await put(VOLBY, { druh: "zminky", zapnuto: false });
    await put(VOLBY, { druh: "zminky", zapnuto: false });
    expect(await put(VOLBY, { druh: "noveVypravy", zapnuto: false })).toEqual({
      status: 200,
      telo: { vypnute: ["noveVypravy", "zminky"] },
    });
    expect((await put(VOLBY, { druh: "zminky", zapnuto: true })).telo).toEqual({ vypnute: ["noveVypravy"] });
    expect(await (await fetch(`${adresa}${VOLBY}`)).json()).toEqual({ vypnute: ["noveVypravy"] });
  });

  it("neznámý druh a špatná hodnota neprojdou", async () => {
    expect((await put(VOLBY, { druh: "vzdy", zapnuto: false })).status).toBe(422);
    expect((await put(VOLBY, { druh: "zminky", zapnuto: "ne" })).status).toBe(422);
    expect(stav.tabulky).toEqual({});
  });

  it("ztlumit jde svůj soukromý chat, cizí ne", async () => {
    expect((await put(ZTLUMENI, { key: CHAT, ztlumeno: true })).status).toBe(200);
    expect(await ponechZajemce(db, [JA], { druh: "soukrome", konverzace: CHAT })).toEqual([]);
    expect((await put(ZTLUMENI, { key: CHAT, ztlumeno: false })).telo).toEqual({ ztlumeno: false });
    expect(await nactiZtlumene(db, JA)).toEqual(new Set());
    expect((await put(ZTLUMENI, { key: CIZI, ztlumeno: true })).status).toBe(403);
  });

  it("neexistující výprava, skupina ani nesmysl ztlumit nejdou", async () => {
    expect((await put(ZTLUMENI, { key: "expedice:neni", ztlumeno: true })).status).toBe(404);
    expect((await put(ZTLUMENI, { key: `skupina:${JAN}`, ztlumeno: true })).status).toBe(422);
    expect((await put(ZTLUMENI, { key: "cokoli", ztlumeno: true })).status).toBe(422);
    expect((await put(ZTLUMENI, { key: "general" })).status).toBe(422);
  });
});

describe("migrace a seznam konverzací", () => {
  it("CHECK v migraci zná stejné druhy jako aplikace", () => {
    const migrace = readFileSync("drizzle/migrations/0036_volby_oznameni.sql", "utf8");
    const druhy = [...(/druh IN \(([^)]*)\)/.exec(migrace)?.[1] ?? "").matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(druhy).toEqual([...DRUHY_OZNAMENI]);
  });

  it("ztlumená konverzace si nechá počet nepřečtených", () => {
    const konverzace: ApiKonverzace = {
      key: "general",
      expeditionId: null,
      channel: "general",
      lastMessage: null,
      unreadCount: 4,
      ztlumeno: true,
    };
    expect(jeApiKonverzace(konverzace)).toBe(true);
    expect(prevedNaPolozky([konverzace], new Map())[0]).toMatchObject({ unreadCount: 4, ztlumeno: true });
  });
});
