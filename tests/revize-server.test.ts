/**
 * Opravy z revize: limity přihlášení, push adresy, mazání v transakci
 * a přehled konverzací. SQL jde přes falešné spojení, bez databáze.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { PgDialect } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";
import type { Db } from "../server/src/db";
import { dotazPrehleduVlaken } from "../server/src/prehled-vlaken";
import { resetPrihlaseniLimitu, smiPokusOUcet } from "../server/src/prihlaseni-limit";
import { jePushSluzba } from "../server/src/push-sluzby";
import { smazSkupinu, smazVypravu } from "../server/src/r2-uklid";
import { nactiSoukromeKonverzace } from "../server/src/soukrome";

/** Zapisuje dotazy; `odpovedi` vrací řádky podle začátku SQL, `spadni` dotaz shodí. */
function falesnaDb(
  odpovedi: (dotaz: string) => unknown[][],
  spadni: (dotaz: string) => boolean = () => false,
): { db: Db; dotazy: string[] } {
  const dotazy: string[] = [];
  const klient = {
    query: async (vstup: string | { text: string }): Promise<{ rows: unknown[] }> => {
      const text = typeof vstup === "string" ? vstup : vstup.text;
      dotazy.push(text);
      if (spadni(text)) throw new Error("db");
      return { rows: odpovedi(text) };
    },
  };
  return { db: drizzle(klient as unknown as Pool) as unknown as Db, dotazy };
}

describe("limity přihlášení podle akce", () => {
  it("společná registrace nespotřebuje pokusy o přihlášení", () => {
    resetPrihlaseniLimitu();
    for (let i = 0; i < 30; i += 1) {
      expect(smiPokusOUcet("10.0.0.1", 1_000 + i, "kod")).toBe(true);
      expect(smiPokusOUcet("10.0.0.1", 1_000 + i, "registrace")).toBe(true);
    }
    expect(smiPokusOUcet("10.0.0.1", 1_050, "prihlaseni")).toBe(true);
  });

  it("jeden e-mail má strop i z různých adres, velikost písmen nerozhoduje", () => {
    resetPrihlaseniLimitu();
    for (let i = 0; i < 20; i += 1) {
      expect(smiPokusOUcet(i % 2 === 0 ? "a@b.cz" : "A@B.cz", 1_000, "email")).toBe(true);
    }
    expect(smiPokusOUcet("a@b.cz", 1_000, "email")).toBe(false);
  });
});

describe("push adresy", () => {
  it("pustí služby prohlížečů", () => {
    for (const adresa of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(jePushSluzba(adresa)).toBe(true);
    }
  });

  it("odmítne cizí a vnitřní adresy i podvržené jméno", () => {
    for (const adresa of [
      "https://evil.example/fcm.googleapis.com",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evilnotify.windows.com/x",
      "https://fcm.googleapis.com@evil.example/x",
      "https://fcm.googleapis.com:8443/x",
      "http://fcm.googleapis.com/x",
      "https://169.254.169.254/latest",
      "nesmysl",
    ]) {
      expect(jePushSluzba(adresa)).toBe(false);
    }
  });
});

describe("mazání nejdřív v databázi", () => {
  it("skupina smaže ankety, skryté zprávy i přílohy a vrátí jejich klíče", async () => {
    const { db, dotazy } = falesnaDb((dotaz) => {
      if (dotaz.startsWith('delete from "zprava_prilohy"')) return [["chat/a.pdf"]];
      if (dotaz.startsWith('delete from "chat_skupiny"')) return [["id"]];
      return [];
    });
    expect(await smazSkupinu(db, "id")).toEqual({ klice: ["chat/a.pdf"] });
    const smazano = dotazy.flatMap((dotaz) => /^delete from "(\w+)"/.exec(dotaz)?.[1] ?? []);
    expect(smazano).toEqual(["ankety", "skryte_zpravy", "zprava_prilohy", "chat_skupiny"]);
    expect(dotazy[0]).toMatch(/^begin/);
    expect(dotazy.at(-1)).toBe("commit");
  });

  it("neexistující výprava vrátí null", async () => {
    const { db } = falesnaDb(() => []);
    expect(await smazVypravu(db, "neni")).toBeNull();
  });

  it("chyba při mazání výpravy vše vrátí a klíče k úložišti nevydá", async () => {
    const { db, dotazy } = falesnaDb(
      () => [],
      (dotaz) => dotaz.startsWith('delete from "expeditions"'),
    );
    await expect(smazVypravu(db, "a")).rejects.toThrow();
    expect(dotazy.at(-1)).toBe("rollback");
  });
});

describe("přehled konverzací", () => {
  it("hledá poslední zprávu i počet po vláknech, ne přes celou tabulku", () => {
    const { sql: text, params } = new PgDialect().sqlToQuery(
      dotazPrehleduVlaken(
        { vlakna: sql`(SELECT id AS klic, id AS vazba FROM t)`, tabulka: sql`zpravy`, sloupec: sql`expedice_id` },
        { viewerId: "u1", precteni: { a: "2026-10-01T10:00:00.000Z" }, ucetOd: null },
      ),
    );
    expect(text.match(/CROSS JOIN LATERAL/g)).toHaveLength(2);
    expect(text.match(/z\.expedice_id = v\.vazba/g)).toHaveLength(2);
    expect(text).not.toContain("DISTINCT ON");
    expect(params).toEqual(["a", "2026-10-01T10:00:00.000Z", null, "u1"]);
  });

  it("soukromé vlákno smazaného partnera zůstane a cizí se nepustí", async () => {
    const ja = "11111111-1111-4111-8111-111111111111";
    const on = "22222222-2222-4222-8222-222222222222";
    const radek = (klic: string): unknown =>
      ({ klic, id: "z1", autor_id: null, autor_jmeno: "Petr", text: "ahoj", created_at: "2026-10-01 10:00:00.5+00", pocet: 2 });
    const { db } = falesnaDb((dotaz) =>
      dotaz.includes("WITH RECURSIVE")
        ? ([radek(`soukrome:${ja}:${on}`), radek(`soukrome:${on}:${on}`)] as unknown[][])
        : [],
    );
    const konverzace = await nactiSoukromeKonverzace(db, ja, {});
    expect(konverzace).toHaveLength(1);
    expect(konverzace[0]).toMatchObject({ partnerId: on, partnerJmeno: "Člen", unreadCount: 2 });
    expect(konverzace[0]?.lastMessage?.createdAt).toBe("2026-10-01T10:00:00.500Z");
  });
});
