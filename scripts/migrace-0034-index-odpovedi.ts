/**
 * Applies drizzle/migrations/0034_index_odpovedi.sql. Idempotent.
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
  const soubor = readFileSync(resolve(process.cwd(), "drizzle/migrations/0034_index_odpovedi.sql"), "utf8");
  const klient = new Client({ connectionString: dbUrl });
  await klient.connect();
  try {
    for (const prikaz of prikazy(soubor)) {
      await klient.query(prikaz);
    }
    const kontrola = await klient.query(
      "SELECT count(*)::int AS pocet FROM pg_indexes WHERE schemaname = 'public' AND indexname IN " +
        "('idx_zpravy_odpoved_na', 'idx_soukrome_zpravy_odpoved_na', 'idx_skupina_zpravy_odpoved_na')",
    );
    const radek = kontrola.rows[0] as { pocet?: number } | undefined;
    if (radek?.pocet !== 3) {
      throw new Error("Migrace 0034 není kompletní.");
    }
  } finally {
    await klient.end();
  }
  console.log(`Migrace 0034 je na ${hostZUrl(dbUrl)}. 3 indexy na odpoved_na_id existují.`);
}

main().catch((chyba: unknown) => {
  const zprava = chyba instanceof Error ? chyba.message : "Migrace selhala.";
  console.error(zprava);
  process.exitCode = 1;
});
