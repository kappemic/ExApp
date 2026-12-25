/** Failed queries reach the log exactly once, inside transactions too. No database. */
import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { logujSelhaneDotazy } from "../server/src/db";

type Hotovo = (chyba: Error | null, vysledek?: unknown) => void;

/** Real `pg.Pool` over a fake connection: `spadni` fails, everything else passes. */
function pool(): Pool {
  class Klient {
    connect(hotovo: Hotovo): void {
      hotovo(null);
    }
    query(text: string, hodnoty?: unknown, hotovo?: Hotovo): Promise<unknown> | undefined {
      const chyba =
        text === "spadni" ? Object.assign(new Error("zkušební"), { code: "23505" }) : null;
      const cb = typeof hodnoty === "function" ? (hodnoty as Hotovo) : hotovo;
      if (cb === undefined) return chyba === null ? Promise.resolve({ rows: [] }) : Promise.reject(chyba);
      cb(chyba, { rows: [] });
      return undefined;
    }
    on(): void {}
    once(): void {}
    removeListener(): void {}
    end(): void {}
  }
  const novy = new Pool({ Client: Klient } as unknown as ConstructorParameters<typeof Pool>[0]);
  logujSelhaneDotazy(novy);
  return novy;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("log selhaných dotazů", () => {
  it("dotaz mimo transakci zapíše jednou", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(pool().query("spadni")).rejects.toThrow("zkušební");
    expect(log.mock.calls).toEqual([
      ['{"event":"db_dotaz_selhal","kod":"23505","text":"zkušební"}'],
    ]);
  });

  it("dotaz v transakci zapíše jednou, i když se spojení použije znovu", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const spolecny = pool();
    for (let i = 1; i <= 3; i += 1) {
      const klient = await spolecny.connect();
      await expect(klient.query("spadni")).rejects.toThrow("zkušební");
      klient.release();
      expect(log).toHaveBeenCalledTimes(i);
    }
    await expect(spolecny.query("spadni")).rejects.toThrow("zkušební");
    expect(log).toHaveBeenCalledTimes(4);
  });

  it("úspěšný dotaz nic nezapíše", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const klient = await pool().connect();
    await klient.query("BEGIN");
    klient.release();
    expect(log).not.toHaveBeenCalled();
  });
});
