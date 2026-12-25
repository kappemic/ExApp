/**
 * Zapomenuté heslo a smazání vlastního účtu: skutečný Express i Drizzle,
 * místo Postgresu spojení, které drží dva účty a jeden kód v paměti.
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import cookieParser from "cookie-parser";
import { drizzle } from "drizzle-orm/node-postgres";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashHesla, overHeslo, podepisToken } from "../server/src/auth";
import { registrujObnovuHesla } from "../server/src/obnova-hesla-routes";
import { registrujUcty } from "../server/src/ucty-routes";

type Radek = Record<string, unknown>;

const SEF = "00000000-0000-4000-8000-000000000001";
const CLEN = "00000000-0000-4000-8000-000000000002";
const HESLO = "stare-heslo-123";
const NOVE = "nove-heslo-456";

const stav = vi.hoisted(() => ({
  users: new Map<string, Record<string, unknown>>(),
  kod: null as Record<string, unknown> | null,
  sql: [] as string[],
}));

/** Sloupce v pořadí dotazu, Drizzle čte řádky jako pole. */
function sloupce(text: string): string[] {
  const seznam = /^select ([\s\S]*?) from /.exec(text)?.[1] ?? / returning ([\s\S]*)$/.exec(text)?.[1] ?? "";
  return seznam.split(", ").map((s) => /"([^"]+)"$/.exec(s.trim())?.[1] ?? s);
}

function vyrid(text: string, p: unknown[]): Radek[] {
  if (/^(begin|commit|rollback)/.test(text)) return [];
  if (text.startsWith('select') && text.includes('from "obnova_hesla"')) {
    const u = [...stav.users.values()].find((x) => x["email"] === p[0]);
    return stav.kod !== null && stav.kod["user_id"] === u?.["id"] ? [stav.kod] : [];
  }
  if (text.includes("to_regclass")) return [{ je: true }];
  // Žádný z účtů nikam nejede, posun náhradníků má vlastní test.
  if (text.startsWith("select") && text.includes('from "expeditions"')) return [];
  if (text.startsWith("select") && text.includes('"is_superadmin" = $1')) {
    return [...stav.users.values()].filter((u) => u["is_superadmin"] === true);
  }
  if (text.startsWith("select") && text.includes('from "users"')) {
    const u = stav.users.get(String(p[0]));
    return u === undefined ? [] : [u];
  }
  if (text.startsWith('insert into "obnova_hesla"')) {
    stav.kod = { user_id: p[0], kod_hash: p[1], created_by: p[2], created_at: p[3], expires_at: p[4] };
    return [];
  }
  if (text.startsWith('delete from "obnova_hesla"')) {
    if (!text.includes("returning")) return [];
    if (stav.kod === null || stav.kod["user_id"] !== p[0] || stav.kod["kod_hash"] !== p[1]) return [];
    const smazany = stav.kod;
    stav.kod = null;
    return [smazany];
  }
  if (text.startsWith('update "users"')) {
    const u = stav.users.get(String(p.at(-1)));
    if (u === undefined) return [];
    u["password_hash"] = p[0];
    return [u];
  }
  if (/^update "(zpravy|soukrome_zpravy|skupina_zpravy)" set "autor_jmeno"/.test(text)) return [];
  if (text.startsWith('delete from "users"')) {
    const u = stav.users.get(String(p[0]));
    stav.users.delete(String(p[0]));
    return u === undefined ? [] : [u];
  }
  throw new Error(`Nečekaný dotaz: ${text}`);
}

vi.mock("../server/src/db", () => {
  const spojeni = {
    query: (dotaz: { text: string; rowMode?: string } | string, parametry: unknown[] = []) => {
      const text = typeof dotaz === "string" ? dotaz : dotaz.text;
      stav.sql.push(text);
      const jmena = sloupce(text);
      const radky = vyrid(text, parametry).map((r) =>
        jmena.map((j) => (r[j] instanceof Date ? (r[j] as Date).toISOString() : (r[j] ?? null))),
      );
      return Promise.resolve({ rows: radky, rowCount: radky.length });
    },
  };
  return { getDb: () => drizzle(spojeni as never) };
});

const smazAvatar = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../server/src/r2-uklid", async (puvodni) => ({
  ...(await puvodni<typeof import("../server/src/r2-uklid")>()),
  smazAvatarUctu: smazAvatar,
}));

let server: Server;
let zaklad = "";
let hash = "";
/** Limity se počítají na adresu a účet, každý test proto chodí odjinud. */
let adresa = 0;

function ucet(id: string, email: string, isSuperadmin: boolean): Radek {
  const cas = "2026-01-01T00:00:00.000Z";
  return {
    id, email, jmeno: "Test", prijmeni: "", password_hash: hash, role: "clen", auth_role: "USER",
    clenstvi: "clen", funkce: null, is_admin: isSuperadmin, is_superadmin: isSuperadmin,
    skola: "", trida: "", bio: "", oblibena_barva: "", avatar_url: null, created_at: cas, updated_at: cas,
  };
}

async function posli(metoda: string, cesta: string, telo?: unknown, kdo?: string): Promise<{ status: number; telo: Radek; cookie: string }> {
  const odpoved = await fetch(`${zaklad}${cesta}`, {
    method: metoda,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": `10.0.0.${String(adresa)}`,
      ...(kdo === undefined ? {} : { Cookie: `exapp_session=${podepisToken(kdo)}` }),
    },
    body: telo === undefined ? undefined : JSON.stringify(telo),
  });
  return {
    status: odpoved.status,
    telo: (await odpoved.json()) as Radek,
    cookie: odpoved.headers.get("set-cookie") ?? "",
  };
}

beforeAll(async () => {
  vi.stubEnv("AUTH_JWT_SECRET", "testovaci-tajemstvi-delsi-nez-32-znaku-x");
  hash = await hashHesla(HESLO);
  const app = express();
  app.set("trust proxy", true);
  app.use(express.json());
  app.use(cookieParser());
  registrujUcty(app);
  registrujObnovuHesla(app);
  await new Promise<void>((hotovo) => {
    server = app.listen(0, "127.0.0.1", () => hotovo());
  });
  zaklad = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((hotovo) => {
    server.close(() => hotovo());
  });
});

beforeEach(() => {
  adresa += 1;
  stav.users = new Map([
    [SEF, ucet(SEF, "sef@test.cz", true)],
    [CLEN, ucet(CLEN, `clen${String(adresa)}@test.cz`, false)],
  ]);
  stav.kod = null;
  stav.sql = [];
  smazAvatar.mockClear();
});

const emailClena = (): string => `clen${String(adresa)}@test.cz`;

describe("zapomenuté heslo", () => {
  it("kód vytvoří jen hlavní admin a ne sám sobě", async () => {
    expect((await posli("POST", `/api/users/${CLEN}/kod-hesla`)).status).toBe(401);
    expect((await posli("POST", `/api/users/${SEF}/kod-hesla`, undefined, CLEN)).status).toBe(403);
    expect((await posli("POST", `/api/users/${SEF}/kod-hesla`, undefined, SEF)).status).toBe(403);
    expect(stav.kod).toBeNull();
  });

  it("s kódem si člen nastaví heslo, přihlásí se a podruhé už kód neplatí", async () => {
    const kod = await posli("POST", `/api/users/${CLEN}/kod-hesla`, undefined, SEF);
    expect(kod.status).toBe(201);
    expect(String(kod.telo["kod"])).toHaveLength(8);
    expect(stav.kod?.["kod_hash"]).not.toBe(kod.telo["kod"]);

    const zadost = { email: emailClena(), kod: kod.telo["kod"], heslo: NOVE };
    const hotovo = await posli("POST", "/api/obnova-hesla", zadost);
    expect(hotovo.status).toBe(200);
    expect(hotovo.telo["user"]).toMatchObject({ id: CLEN });
    expect(JSON.stringify(hotovo.telo)).not.toContain("$2");
    expect(hotovo.cookie).toContain("exapp_session=");
    expect(await overHeslo(NOVE, String(stav.users.get(CLEN)?.["password_hash"]))).toBe(true);

    expect((await posli("POST", "/api/obnova-hesla", zadost)).status).toBe(401);
  });

  it("neznámý e-mail a špatný kód vrátí stejnou odpověď", async () => {
    await posli("POST", `/api/users/${CLEN}/kod-hesla`, undefined, SEF);
    const spatnyKod = await posli("POST", "/api/obnova-hesla", { email: emailClena(), kod: "AAAAAAAA", heslo: NOVE });
    const neznamy = await posli("POST", "/api/obnova-hesla", { email: "nikdo@test.cz", kod: "AAAAAAAA", heslo: NOVE });
    expect(spatnyKod.status).toBe(401);
    expect(neznamy).toEqual(spatnyKod);
    expect(stav.users.get(CLEN)?.["password_hash"]).toBe(hash);
  });

  it("vypršelý kód heslo nezmění", async () => {
    const kod = await posli("POST", `/api/users/${CLEN}/kod-hesla`, undefined, SEF);
    if (stav.kod !== null) stav.kod["expires_at"] = new Date(Date.now() - 1000);
    const odpoved = await posli("POST", "/api/obnova-hesla", { email: emailClena(), kod: kod.telo["kod"], heslo: NOVE });
    expect(odpoved.status).toBe(410);
    expect(stav.users.get(CLEN)?.["password_hash"]).toBe(hash);
  });

  it("hádání kódu k jednomu e-mailu zastaví limit", async () => {
    let posledni = 0;
    for (let i = 0; i < 11; i += 1) {
      posledni = (await posli("POST", "/api/obnova-hesla", { email: emailClena(), kod: "AAAAAAAA", heslo: NOVE })).status;
    }
    expect(posledni).toBe(429);
  });
});

describe("smazání vlastního účtu", () => {
  it("bez přihlášení, bez hesla ani se špatným heslem nic nesmaže", async () => {
    expect((await posli("DELETE", "/api/me", { heslo: HESLO })).status).toBe(401);
    expect((await posli("DELETE", "/api/me", {}, CLEN)).status).toBe(422);
    const spatne = await posli("DELETE", "/api/me", { heslo: "spatne-heslo" }, CLEN);
    expect(spatne.status).toBe(422);
    expect(spatne.telo).toMatchObject({ error: { details: { heslo: ["Heslo nesedí."] } } });
    expect(stav.users.size).toBe(2);
  });

  it("poslední hlavní admin svůj účet nesmaže", async () => {
    expect((await posli("DELETE", "/api/me", { heslo: HESLO }, SEF)).status).toBe(403);
    expect(stav.users.has(SEF)).toBe(true);
  });

  it("se správným heslem smaže účet, jména u zpráv, cookie i avatar", async () => {
    const odpoved = await posli("DELETE", "/api/me", { heslo: HESLO }, CLEN);
    expect(odpoved.status).toBe(200);
    expect(odpoved.cookie).toMatch(/exapp_session=;/);
    expect([...stav.users.keys()]).toEqual([SEF]);
    for (const tabulka of ["zpravy", "soukrome_zpravy", "skupina_zpravy"]) {
      expect(stav.sql.some((s) => s.startsWith(`update "${tabulka}" set "autor_jmeno"`))).toBe(true);
    }
    expect(stav.sql.at(-1)).toBe("commit");
    await vi.waitFor(() => expect(smazAvatar).toHaveBeenCalledWith(CLEN, null));
  });
});
