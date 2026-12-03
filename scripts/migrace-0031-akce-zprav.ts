/**
 * Applies drizzle/migrations/0031_akce_zprav.sql. Idempotent.
 * Prints only the database host, never the connection string.
 */
import { Client } from "pg";
import dotenv from "dotenv";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

dotenv.config({ path: resolve(process.cwd(), ".env.local") });
dotenv.config();

function hostZUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "(nečitelná URL)";
  }
}

function prikazy(sql: string): string[] {
  return sql
    .split(";")
    .map((cast) =>
      cast
        .split(/\r?\n/)
        .filter((radek) => !radek.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter((cast) => cast.length > 0);
}

async function main(): Promise<void> {
  const dbUrl = process.env["DATABASE_URL"];
  if (dbUrl === undefined || dbUrl.trim().length === 0) {
    throw new Error("Chybí DATABASE_URL.");
  }
  const soubor = readFileSync(resolve(process.cwd(), "drizzle/migrations/0031_akce_zprav.sql"), "utf8");
  const klient = new Client({ connectionString: dbUrl });
  await klient.connect();
  try {
    for (const prikaz of prikazy(soubor)) {
      await klient.query(prikaz);
    }
    const kontrola = await klient.query(
      "SELECT to_regclass('public.skryte_zpravy') AS tabulka, " +
        "(SELECT count(*)::int FROM information_schema.columns WHERE column_name IN ('odpoved_na_id', 'upraveno_at') " +
        "AND table_name IN ('zpravy', 'soukrome_zpravy', 'skupina_zpravy')) AS sloupce",
    );
    const radek = kontrola.rows[0] as { tabulka?: string | null; sloupce?: number } | undefined;
    if (radek?.tabulka !== "skryte_zpravy" || radek.sloupce !== 6) {
      throw new Error("Migrace 0031 není kompletní.");
    }
  } finally {
    await klient.end();
  }
  console.log(`Migrace 0031 je na ${hostZUrl(dbUrl)}. Tabulka skryte_zpravy a 6 sloupců existují.`);
}

main().catch((chyba: unknown) => {
  const zprava = chyba instanceof Error ? chyba.message : "Migrace selhala.";
  console.error(zprava);
  process.exitCode = 1;
});
