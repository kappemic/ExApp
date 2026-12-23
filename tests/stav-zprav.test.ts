import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { jeKonverzaceKlic } from "../drizzle/schema/konverzace_precteni";
import { KLIC_DORUCENI, noveDorucene, rozdelLidi, slozZnacky } from "../server/src/stav-zprav";
import { jeKdoVidel, jeStavKonverzace, popisekStavu, stavZpravy } from "../src/shared/api-typy/stav-zprav";
import type { ApiKonverzace } from "../src/shared/api-types";

const v = (minuta: number): string => new Date(Date.UTC(2026, 11, 23, 10, minuta)).toISOString();

describe("stavZpravy", () => {
  it("odesláno, doručeno, přečteno podle časů ostatních", () => {
    expect(stavZpravy(v(5), { precteno: [], doruceno: [] }).druh).toBe("odeslano");
    expect(stavZpravy(v(5), { precteno: [v(4)], doruceno: [v(4)] }).druh).toBe("odeslano");
    expect(stavZpravy(v(5), { precteno: [v(4)], doruceno: [v(6)] }).druh).toBe("doruceno");
    expect(stavZpravy(v(5), { precteno: [v(6), v(7), v(1)], doruceno: [v(7)] })).toEqual({ druh: "precteno", precetlo: 2 });
  });

  it("popisek skloňuje počet čtenářů", () => {
    const precteno = (precetlo: number) => popisekStavu({ druh: "precteno", precetlo }, true);
    expect([precteno(1), precteno(3), precteno(5)]).toEqual(["Přečetl 1 člověk", "Přečetli 3 lidé", "Přečetlo 5 lidí"]);
    expect(popisekStavu({ druh: "precteno", precetlo: 1 }, false)).toBe("Přečteno");
  });

  it("odpověď serveru se ověří", () => {
    expect(jeStavKonverzace({ precteno: [v(1)], doruceno: [] })).toBe(true);
    expect(jeStavKonverzace({ precteno: [1], doruceno: [] })).toBe(false);
  });
});

describe("značky na serveru", () => {
  it("rozdělí lidi na ty, co zprávu viděli, a ty, kterým jen přišla", () => {
    const znacka = (userId: string, minuta: number) => ({ userId, cas: new Date(v(minuta)) });
    expect(
      rozdelLidi(
        [znacka("videl", 6), znacka("driv", 4)],
        [znacka("videl", 5), znacka("driv", 5), znacka("nic", 3)],
        new Date(v(5)),
      ),
    ).toEqual({ videli: ["videl"], doruceno: ["driv"] });
  });

  it("odpověď se jmény se ověří", () => {
    expect(jeKdoVidel({ videli: [{ id: "a", jmeno: "Jana", avatarUrl: null }], doruceno: [] })).toBe(true);
    expect(jeKdoVidel({ videli: [{ id: "a" }], doruceno: [] })).toBe(false);
  });

  it("bere nejnovější značku člověka a přečtené počítá i jako doručené", () => {
    const cas = (minuta: number) => new Date(v(minuta));
    expect(
      slozZnacky(
        [{ userId: "a", cas: cas(3) }, { userId: "a", cas: cas(6) }],
        [{ userId: "a", cas: cas(5) }, { userId: "b", cas: cas(4) }],
      ),
    ).toEqual({ precteno: [v(6)], doruceno: [v(4), v(6)] });
  });

  it("doručení se zapíše jen kvůli novější cizí zprávě", () => {
    const konverzace = [
      { key: "general", lastMessage: { autorId: "jiny", createdAt: v(5) } },
      { key: "dulezite", lastMessage: { autorId: "ja", createdAt: v(9) } },
      { key: "expedice:x", lastMessage: null },
    ] as unknown as ApiKonverzace[];
    expect(noveDorucene(konverzace, v(4), "ja")).toEqual(["general"]);
    expect(noveDorucene(konverzace, v(6), "ja")).toEqual([]);
    expect(noveDorucene(konverzace, undefined, "ja")).toEqual(["general"]);
  });

  it("klíč doručení nejde zapsat jako přečtení konverzace", () => {
    expect(jeKonverzaceKlic(KLIC_DORUCENI)).toBe(false);
  });

  it("přečtení posílá událost stav, ne zmena (jinak by se klienti točili dokola)", () => {
    const routy = readFileSync("server/src/diskuze-routes.ts", "utf8");
    expect(routy.match(/oznamStavKonverzace\(/g)?.length).toBe(2);
    expect(readFileSync("public/push-sw.js", "utf8")).toContain("/api/diskuze/doruceno");
  });
});

describe("GET stav a POST doruceno", () => {
  it("cizí soukromý chat nevydá ani nepotvrdí, účastník dostane jen časy", async () => {
    vi.resetModules();
    const ja = "11111111-1111-1111-1111-111111111111";
    const partner = "22222222-2222-2222-2222-222222222222";
    const cizi = "33333333-3333-3333-3333-333333333333";
    const zapsano: unknown[] = [];
    vi.doMock("../server/src/auth", () => ({
      vyzadujPrihlaseni: (req: { headers: Record<string, string | undefined>; uzivatel?: { id: string } }, _res: unknown, dalsi: () => void) => {
        req.uzivatel = { id: req.headers["x-test-user"] ?? "" };
        dalsi();
        return Promise.resolve();
      },
    }));
    vi.doMock("../server/src/db", () => ({
      getDb: () => ({
        select: () => ({ from: () => ({ where: () => Promise.resolve([{ userId: partner, cas: new Date(v(6)) }]) }) }),
        insert: () => ({
          values: (hodnoty: unknown) => {
            zapsano.push(hodnoty);
            return { onConflictDoUpdate: () => Promise.resolve() };
          },
        }),
      }),
    }));
    const express = (await import("express")).default;
    const { registrujStavZprav } = await import("../server/src/stav-zprav");
    const { klicSoukromehoChatu } = await import("../src/shared/soukromy-klic");
    const app = express();
    app.use(express.json());
    registrujStavZprav(app);
    const server = app.listen(0);
    const zaklad = `http://127.0.0.1:${String((server.address() as { port: number }).port)}/api/diskuze`;
    const klic = klicSoukromehoChatu(ja, partner) ?? "";
    const stav = (kdo: string, ktery: string) =>
      fetch(`${zaklad}/stav?klic=${encodeURIComponent(ktery)}`, { headers: { "x-test-user": kdo } });
    const doruceno = (kdo: string) =>
      fetch(`${zaklad}/doruceno`, {
        method: "POST",
        headers: { "x-test-user": kdo, "Content-Type": "application/json" },
        body: JSON.stringify({ klic }),
      });
    try {
      expect((await stav(cizi, klic)).status).toBe(403);
      expect((await stav(ja, "nesmysl")).status).toBe(422);
      expect(await (await stav(ja, klic)).json()).toEqual({ precteno: [v(6)], doruceno: [v(6)] });
      expect((await doruceno(cizi)).status).toBe(403);
      expect(zapsano).toHaveLength(0);
      expect((await doruceno(partner)).status).toBe(200);
      expect(zapsano).toMatchObject([{ userId: partner, conversationKey: "doruceno" }]);
    } finally {
      server.close();
      vi.doUnmock("../server/src/auth");
      vi.doUnmock("../server/src/db");
    }
  });
});
