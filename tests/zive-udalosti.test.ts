import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tykaSeKonverzace } from "../src/lib/zive-udalosti";
import { jeZivaZmena } from "../src/shared/api-typy/zive";

describe("live chat events", () => {
  it("matches the conversation key or a resync", () => {
    expect(tykaSeKonverzace("*", "general")).toBe(true);
    expect(tykaSeKonverzace("expedice:Brdy", "expedice:brdy")).toBe(true);
    expect(tykaSeKonverzace("dulezite", "general")).toBe(false);
  });

  it("accepts only a short string key", () => {
    expect(jeZivaZmena({ klic: "general" })).toBe(true);
    expect(jeZivaZmena({ klic: "" })).toBe(false);
    expect(jeZivaZmena({ klic: 5 })).toBe(false);
    expect(jeZivaZmena(null)).toBe(false);
  });

  it("server sends only the key and every chat write emits it", () => {
    const bus = readFileSync("server/src/zive-udalosti.ts", "utf8");
    expect(bus).toContain("JSON.stringify({ klic })");
    expect(bus).toContain("ucastniciSoukromeho(klic)");
    const diskuze = readFileSync("server/src/diskuze-routes.ts", "utf8");
    expect(diskuze.match(/oznamZmenuKonverzace\(/g)?.length).toBe(6);
    const skupiny = readFileSync("server/src/skupiny.ts", "utf8");
    expect(skupiny.match(/oznamZmenuKonverzace\(/g)?.length).toBe(2);
  });
});

describe("SSE stream over HTTP", () => {
  it("delivers a change to the connected account, private keys only to participants", async () => {
    const { vi } = await import("vitest");
    vi.resetModules();
    vi.doMock("../server/src/auth", () => ({
      vyzadujPrihlaseni: (req: { headers: Record<string, string | undefined>; uzivatel?: { id: string } }, _res: unknown, dalsi: () => void) => {
        req.uzivatel = { id: req.headers["x-test-user"] ?? "" };
        dalsi();
        return Promise.resolve();
      },
    }));
    const express = (await import("express")).default;
    const { registrujZiveUdalosti, oznamZmenuKonverzace, pocetSpojeni } = await import("../server/src/zive-udalosti");
    const { kompreseOdpovedi } = await import("../server/src/komprese");
    const app = express();
    // Same order as server/src/index.ts: compression must not hold the stream back.
    app.use(kompreseOdpovedi);
    registrujZiveUdalosti(app);
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    const ja = "11111111-1111-1111-1111-111111111111";
    const partner = "22222222-2222-2222-2222-222222222222";
    const cizi = "33333333-3333-3333-3333-333333333333";
    const zruseni = new AbortController();
    const otevri = async (id: string) => {
      const odpoved = await fetch(`http://127.0.0.1:${String(port)}/api/diskuze/zive`, {
        headers: { "x-test-user": id, "accept-encoding": "br" },
        signal: zruseni.signal,
      });
      expect(odpoved.headers.get("content-type")).toContain("text/event-stream");
      const ctenar = odpoved.body!.getReader();
      let text = "";
      const dekoder = new TextDecoder();
      return {
        cti: async (do_: string) => {
          while (!text.includes(do_)) {
            const { value, done } = await ctenar.read();
            if (done) break;
            text += dekoder.decode(value);
          }
          return text;
        },
        text: () => text,
      };
    };
    try {
      const muj = await otevri(ja);
      const jeho = await otevri(cizi);
      await muj.cti("retry:");
      await jeho.cti("retry:");
      expect(pocetSpojeni()).toBe(2);
      const { klicSoukromehoChatu } = await import("../src/shared/soukromy-klic");
      const soukromy = klicSoukromehoChatu(ja, partner) ?? "";
      expect(soukromy.startsWith("soukrome:")).toBe(true);
      oznamZmenuKonverzace(soukromy);
      oznamZmenuKonverzace("general");
      const mujText = await muj.cti('"general"');
      const jehoText = await jeho.cti('"general"');
      expect(mujText).toContain("event: zmena");
      expect(mujText).toContain(JSON.stringify({ klic: soukromy }));
      expect(jehoText).not.toContain(soukromy);
      // Past the 1024 byte compression threshold the stream must stay open.
      for (let i = 0; i < 40; i += 1) oznamZmenuKonverzace("dulezite");
      oznamZmenuKonverzace("posledni");
      expect(await muj.cti('"posledni"')).toContain('"posledni"');
      expect(pocetSpojeni()).toBe(2);
    } finally {
      zruseni.abort();
      server.closeAllConnections();
      server.close();
      vi.doUnmock("../server/src/auth");
    }
  });
});
