/**
 * Náhradníci: skutečné funkce i Drizzle, místo Postgresu malá databáze v paměti.
 * Umí to, na čem souběh stojí: každá transakce vidí jen potvrzená data a své
 * vlastní zápisy a FOR UPDATE drží řádek výpravy až do konce transakce.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../server/src/db";
import {
  nactiNahradniky,
  obsadMisto,
  poradnikBezi,
  posunPoSmazaniUctu,
  ulozUpravuVypravy,
  uvolniMisto,
  vyradNahradnika,
  zamkniVypravyUctu,
} from "../server/src/nahradnici";
import { doplnVzkazy } from "../server/src/vzkazy";
import { validujPrihlasku } from "../server/src/validace";
import { teloPosunuNahradnika } from "../server/src/push-texty";
import { moznostUcasti, poradiNahradnika } from "../src/lib/nahradnici";
import type { ApiNahradnik } from "../src/shared/api-types";

type Radek = Record<string, unknown>;
type Data = Record<string, Radek[]>;

let potvrzeno: Data = {};
let maTabulku = true;
let cas = 0;
const zamky = new Map<string, Promise<void>>();

/** Podmínky `"sloupec" = $1` a `"sloupec" in ($1, $2)` spojené přes AND. */
function filtr(kde: string, p: unknown[]): (r: Radek) => boolean {
  const casti = [...kde.matchAll(/"(\w+)" (?:= \$(\d+)|in \(([^)]*)\))/g)].map((m) => ({
    sloupec: String(m[1]),
    hodnoty: (m[2] ?? String(m[3]).replaceAll("$", "")).split(", ").map((i) => p[Number(i) - 1]),
  }));
  return (r) => casti.every((c) => c.hodnoty.includes(r[c.sloupec]));
}

class Spojeni {
  private zapisy: ((data: Data) => void)[] = [];
  private uvolnit: (() => void)[] = [];
  private drzim = new Set<string>();
  private vTransakci = false;

  private pohled(): Data {
    const data = structuredClone(potvrzeno);
    for (const zapis of this.zapisy) zapis(data);
    return data;
  }

  private zapis(zmena: (data: Data) => void): void {
    if (this.vTransakci) this.zapisy.push(zmena);
    else zmena(potvrzeno);
  }

  private async zamkni(id: string): Promise<void> {
    if (this.drzim.has(id)) return;
    while (zamky.has(id)) await zamky.get(id);
    this.drzim.add(id);
    let pustit = (): void => undefined;
    zamky.set(id, new Promise<void>((hotovo) => { pustit = hotovo; }));
    this.uvolnit.push(() => { zamky.delete(id); pustit(); });
  }

  async query(dotaz: { text: string } | string, p: unknown[] = []): Promise<{ rows: unknown[] }> {
    const text = typeof dotaz === "string" ? dotaz : dotaz.text;
    await new Promise((dal) => setImmediate(dal));
    if (/^(begin|commit|rollback)/.test(text)) {
      this.vTransakci = text.startsWith("begin");
      if (text === "commit") for (const zapis of this.zapisy) zapis(potvrzeno);
      this.zapisy = [];
      if (!this.vTransakci) {
        this.drzim.clear();
        for (const pustit of this.uvolnit.splice(0)) pustit();
      }
      return { rows: [] };
    }
    if (text.includes("to_regclass")) return { rows: [{ je: maTabulku }] };
    const vyber = /^select ([\s\S]*?) from /.exec(text)?.[1] ?? / returning ([\s\S]*)$/.exec(text)?.[1] ?? "";
    const sloupce = vyber.split(", ").map((s) => /"(\w+)"$/.exec(s)?.[1] ?? s);
    const radky = (await this.vyrid(text, p)).map((r) =>
      sloupce.map((s) => (s === "count(*)" ? r["pocet"] : r[s] instanceof Date ? (r[s] as Date).toISOString() : (r[s] ?? null))),
    );
    return { rows: radky };
  }

  private async vyrid(text: string, p: unknown[]): Promise<Radek[]> {
    const tabulka = /(?:from|into|update) "(\w+)"/.exec(text)?.[1] ?? "";
    if (tabulka === "nahradnici" && !maTabulku) throw new Error("relation nahradnici does not exist");
    const plati = filtr(/ where ([\s\S]*?)(?: order by| returning| for update|$)/.exec(text)?.[1] ?? "", p);

    if (text.startsWith("insert")) {
      const jmena = [...(/\(([^)]*)\) values/.exec(text)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((m) => String(m[1]));
      const nove = [...(/ values ([\s\S]*?)(?: on conflict| returning|$)/.exec(text)?.[1] ?? "").matchAll(/\(([^)]*)\)/g)].map((m) => {
        const radek: Radek = {};
        String(m[1]).split(", ").forEach((h, i) => {
          if (h.startsWith("$")) radek[String(jmena[i])] = p[Number(h.slice(1)) - 1];
        });
        cas += 1;
        return { id: `prihlaska-${String(cas)}`, created_at: new Date(1_700_000_000_000 + cas), ...radek } as Radek;
      });
      const uzJe = (r: Radek): boolean =>
        r["user_id"] !== undefined && (this.pohled()[tabulka] ?? []).some((x) => x["expedition_id"] === r["expedition_id"] && x["user_id"] === r["user_id"]);
      const kolize = nove.some(uzJe);
      if (kolize && !text.includes("on conflict")) throw Object.assign(new Error("duplicate key"), { code: "23505" });
      const vlozit = nove.filter((r) => !uzJe(r));
      this.zapis((data) => data[tabulka]?.push(...vlozit));
      return vlozit;
    }
    if (text.startsWith("delete")) {
      const smazane = (this.pohled()[tabulka] ?? []).filter(plati);
      this.zapis((data) => { data[tabulka] = (data[tabulka] ?? []).filter((r) => !plati(r)); });
      return smazane;
    }
    if (text.startsWith("update")) {
      const zmena = Object.fromEntries(
        [...(/ set ([\s\S]*?) where/.exec(text)?.[1] ?? "").matchAll(/"(\w+)" = \$(\d+)/g)].map((m) => [m[1], p[Number(m[2]) - 1]]),
      );
      this.zapis((data) => { for (const r of data[tabulka] ?? []) if (plati(r)) Object.assign(r, zmena); });
      return [];
    }
    // Výpravy člověka, který maže účet.
    if (text.includes('"organizator_id" = ')) {
      const kdo = p[1];
      const data = this.pohled();
      const ids = [...(data["participants"] ?? []), ...(data["nahradnici"] ?? [])].filter((r) => r["user_id"] === kdo).map((r) => r["expedition_id"]);
      const moje = (data["expeditions"] ?? []).filter((r) => r["organizator_id"] === kdo || ids.includes(r["id"]));
      for (const r of moje) await this.zamkni(String(r["id"]));
      return moje;
    }
    if (text.includes("for update")) await this.zamkni(String(p[0]));
    const data = this.pohled();
    let radky = (data[tabulka] ?? []).filter(plati);
    if (text.includes("inner join")) {
      radky = radky.map((r) => ({ ...(data["users"] ?? []).find((u) => u["id"] === r["user_id"]), ...r }));
    }
    if (text.includes("count(*)")) return [{ pocet: radky.length }];
    if (text.includes("order by")) radky.sort((a, b) => Number(a["created_at"]) - Number(b["created_at"]));
    const limit = / limit \$(\d+)/.exec(text)?.[1];
    return limit === undefined ? radky : radky.slice(0, Number(p[Number(limit) - 1]));
  }

  release(): void { /* spojení se nesdílí */ }
}

class FalesnyPool {
  query(dotaz: { text: string }, p?: unknown[]): Promise<{ rows: unknown[] }> {
    return new Spojeni().query(dotaz, p);
  }
  connect(): Promise<Spojeni> {
    return Promise.resolve(new Spojeni());
  }
}

const db = drizzle(new FalesnyPool() as never) as unknown as Db;
const VYPRAVA = "tatry";

function pripravVypravu(kapacita: number, jedou: string[], cekaji: string[] = [], datum = "2099-06-01"): void {
  zamky.clear();
  maTabulku = true;
  const radek = (user_id: string): Radek => {
    cas += 1;
    return { id: `p-${user_id}`, expedition_id: VYPRAVA, user_id, created_at: new Date(1_700_000_000_000 + cas) };
  };
  potvrzeno = {
    expeditions: [{ id: VYPRAVA, nazev: "Tatry", datum, datum_do: null, stav: "volno", kapacita_celkem: kapacita, kapacita_prihlaseno: jedou.length, organizator_id: null, created_at: new Date(0) }],
    participants: jedou.map(radek),
    nahradnici: cekaji.map(radek),
    vzkazy_prihlasek: [],
    users: ["a", "b", "c", "d", "e"].map((id) => ({ id, jmeno: id.toUpperCase(), prijmeni: "Test", email: `${id}@test.cz`, avatar_url: null })),
  };
}

const jedou = (): unknown[] => (potvrzeno["participants"] ?? []).map((r) => r["user_id"]);
const cekaji = (): unknown[] => (potvrzeno["nahradnici"] ?? []).map((r) => r["user_id"]);

beforeEach(() => pripravVypravu(2, ["a", "b"]));

/** První test: stav „tabulka existuje“ si server pamatuje do restartu. */
describe("před migrací 0035", () => {
  it("přihlášení i odhlášení fungují jako dřív, jen bez pořadníku", async () => {
    maTabulku = false;
    expect((await obsadMisto(db, VYPRAVA, "c", true)).stav).toBe("plno");
    expect(await uvolniMisto(db, VYPRAVA, { userId: "a" })).toEqual({ pocet: 1, posunuti: [] });
    expect((await obsadMisto(db, VYPRAVA, "c", false)).stav).toBe("prihlasen");
    expect(await nactiNahradniky(db, { id: VYPRAVA, stav: "volno", datum: "2099-06-01" })).toBeNull();
    expect(jedou()).toEqual(["b", "c"]);
  });
});

describe("souběh", () => {
  it("poslední místo dostane jen jeden, ostatní skončí v pořadníku", async () => {
    pripravVypravu(2, ["a"]);
    const vysledky = await Promise.all(["b", "c", "d", "e"].map((kdo) => obsadMisto(db, VYPRAVA, kdo, true)));
    expect(vysledky.filter((v) => v.stav === "prihlasen")).toHaveLength(1);
    expect(jedou()).toHaveLength(2);
    expect(cekaji()).toHaveLength(3);
  });

  it("uvolněné místo dostane náhradník, ne ten, kdo se ve stejnou chvíli přihlašuje", async () => {
    pripravVypravu(2, ["a", "b"], ["c"]);
    const [uvolneno, novy] = await Promise.all([
      uvolniMisto(db, VYPRAVA, { userId: "a" }),
      obsadMisto(db, VYPRAVA, "d", false),
    ]);
    expect(uvolneno).toEqual({ pocet: 2, posunuti: ["c"] });
    expect(novy.stav).toBe("plno");
    expect(jedou()).toEqual(["b", "c"]);
  });

  it("dva odhlášení naráz posunou dva různé náhradníky", async () => {
    pripravVypravu(2, ["a", "b"], ["c", "d", "e"]);
    await Promise.all([uvolniMisto(db, VYPRAVA, { userId: "a" }), uvolniMisto(db, VYPRAVA, { userId: "b" })]);
    expect(jedou()).toEqual(["c", "d"]);
    expect(cekaji()).toEqual(["e"]);
  });

  it("dvojité klepnutí na přihlášení založí jednu přihlášku", async () => {
    pripravVypravu(5, []);
    const stavy = (await Promise.all([1, 2].map(() => obsadMisto(db, VYPRAVA, "a", false)))).map((v) => v.stav);
    expect(stavy.sort()).toEqual(["kolize", "prihlasen"]);
    expect(jedou()).toEqual(["a"]);
  });
});

describe("pořadník", () => {
  it("řadí podle příchodu a opakované zařazení pořadí nemění", async () => {
    for (const kdo of ["d", "c", "d"]) expect((await obsadMisto(db, VYPRAVA, kdo, true)).stav).toBe("nahradnik");
    const seznam = await nactiNahradniky(db, { id: VYPRAVA, stav: "volno", datum: "2099-06-01" });
    expect(seznam?.map((n) => n.jmeno)).toEqual(["D Test", "C Test"]);
    await vyradNahradnika(db, VYPRAVA, "d");
    expect(cekaji()).toEqual(["c"]);
  });

  it("kdo už jede, náhradníkem se nestane", async () => {
    expect((await obsadMisto(db, VYPRAVA, "a", true)).stav).toBe("kolize");
    expect(cekaji()).toEqual([]);
  });

  it("odebrání adminem i odhlášení posune prvního", async () => {
    pripravVypravu(2, ["a", "b"], ["c", "d"]);
    expect((await uvolniMisto(db, VYPRAVA, { ucastnikId: "p-a" }))?.posunuti).toEqual(["c"]);
    expect(await uvolniMisto(db, VYPRAVA, { ucastnikId: "neexistuje" })).toBeNull();
    expect(cekaji()).toEqual(["d"]);
  });

  it("vyšší kapacita přihlásí tolik lidí, kolik přibylo míst, a nula všechny", async () => {
    pripravVypravu(2, ["a", "b"], ["c", "d", "e"]);
    expect(await ulozUpravuVypravy(db, VYPRAVA, { kapacitaCelkem: 3 })).toMatchObject({ pocet: 3, posunuti: ["c"] });
    expect(await ulozUpravuVypravy(db, VYPRAVA, { kapacitaCelkem: 2 })).toBe("malaKapacita");
    expect(await ulozUpravuVypravy(db, VYPRAVA, { kapacitaCelkem: 0 })).toMatchObject({ pocet: 5, posunuti: ["d", "e"] });
    expect(await ulozUpravuVypravy(db, "neni", { kapacitaCelkem: 3 })).toBeNull();
  });

  it("smazaný účet pustí náhradníka na svoje místo", async () => {
    pripravVypravu(2, ["a", "b"], ["c"]);
    const posuny = await db.transaction(async (tx) => {
      const vypravy = await zamkniVypravyUctu(tx as unknown as Db, "a");
      // Kaskádu při mazání účtu dělá Postgres.
      potvrzeno["participants"] = (potvrzeno["participants"] ?? []).filter((r) => r["user_id"] !== "a");
      return await posunPoSmazaniUctu(tx as unknown as Db, vypravy);
    });
    expect(posuny).toEqual([{ expeditionId: VYPRAVA, userIds: ["c"] }]);
    expect(jedou()).toEqual(["b", "c"]);
  });

  it("v den odjezdu už nikoho sám nepřihlásí", async () => {
    pripravVypravu(2, ["a", "b"], ["c"], "2020-01-01");
    expect((await uvolniMisto(db, VYPRAVA, { userId: "a" }))?.posunuti).toEqual([]);
    expect(poradnikBezi({ stav: "volno", datum: "2026-12-25" }, "2026-12-25")).toBe(false);
    expect(poradnikBezi({ stav: "volno", datum: "2026-12-26" }, "2026-12-25")).toBe(true);
    expect(poradnikBezi({ stav: "proběhlá", datum: "2026-12-26" }, "2026-12-25")).toBe(false);
  });
});

describe("co člověk uvidí", () => {
  const seznam = ["c", "d"].map((userId) => ({ userId, jmeno: userId, avatarUrl: null, createdAt: "" }) as unknown as ApiNahradnik);

  it("tlačítko podle volných míst a pořadníku", () => {
    expect(moznostUcasti(false, seznam, "a")).toBe("prihlasit");
    expect(moznostUcasti(true, seznam, "a")).toBe("nahradnik");
    expect(moznostUcasti(true, seznam, "d")).toBe("ceka");
    expect(moznostUcasti(true, null, "a")).toBe("plno");
    expect(poradiNahradnika(seznam, "d")).toBe(2);
    expect(poradiNahradnika(null, "d")).toBe(0);
  });

  it("oznámení vede na výpravu", () => {
    expect(teloPosunuNahradnika({ id: "tatry", nazev: "Tatry ", datum: "2099-06-01", datumDo: null })).toMatchObject({
      title: "Tatry",
      body: expect.stringContaining("Uvolnilo se místo, jedeš!") as string,
      url: "/vypravy/tatry",
    });
  });
});

describe("vzkaz k přihlášce", () => {
  const ucastnik = (id: string, userId: string) => ({ id, expeditionId: VYPRAVA, userId, clenId: null, jmeno: userId, status: "prihlasen" as const, createdAt: "2099-01-01T00:00:00.000Z" });

  it("uloží se s přihláškou a dostane ho jen organizátor", async () => {
    pripravVypravu(5, ["a"]);
    const vysledek = await obsadMisto(db, VYPRAVA, "b", false, "Vezmu auto");
    if (vysledek.stav !== "prihlasen") throw new Error("nepřihlášen");
    const lide = [ucastnik("p-a", "a"), ucastnik(vysledek.id, "b")];
    expect((await doplnVzkazy(db, lide, "o", "o")).map((u) => u.vzkaz)).toEqual([undefined, "Vezmu auto"]);
    expect(await doplnVzkazy(db, lide, "o", "a")).toEqual(lide);
    expect(await doplnVzkazy(db, lide, "o", "b")).toEqual(lide);
    expect(await doplnVzkazy(db, lide, null, "a")).toEqual(lide);
  });

  it("bez vzkazu ani na plné výpravě se nic neuloží", async () => {
    pripravVypravu(2, ["a"]);
    await obsadMisto(db, VYPRAVA, "b", false);
    await obsadMisto(db, VYPRAVA, "c", false, "Pozdě");
    expect(potvrzeno["vzkazy_prihlasek"]).toEqual([]);
  });

  it("validace: tělo je nepovinné, prázdný vzkaz se zahodí, limit je 300", () => {
    expect(validujPrihlasku(undefined).data).toEqual({ vzkaz: null });
    expect(validujPrihlasku({ vzkaz: "  " }).data).toEqual({ vzkaz: null });
    expect(validujPrihlasku({ vzkaz: ` ${"a".repeat(300)} ` }).data).toEqual({ vzkaz: "a".repeat(300) });
    expect(validujPrihlasku({ vzkaz: "a".repeat(301) }).uspech).toBe(false);
    expect(validujPrihlasku({ vzkaz: 5 }).uspech).toBe(false);
  });
});
