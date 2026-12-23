/**
 * Polls in chat messages: reading them with a page of messages, saving a new
 * one with its message, and POST /api/diskuze/zprava/:druh/:id/hlas.
 */
import { and, eq, inArray } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { anketaHlasy, ankety, type AnketaRow } from "../../drizzle/schema/ankety";
import type { DruhZpravy } from "../../src/shared/api-types";
import {
  overAnketu,
  type ApiAnketa,
  type HlasovatResponse,
  type NovaAnketa,
} from "../../src/shared/api-typy/anketa";
import type { ClovekStavu } from "../../src/shared/api-typy/stav-zprav";
import { vyzadujPrihlaseni, type AutentizovanyRequest } from "./auth";
import { posliChybu, vnitrniChyba } from "./chyby";
import { getDb, type Db } from "./db";
import { slozZobrazovaneJmeno } from "./diskuze";
import { nactiProfily } from "./soukrome";
import type { VysledekTelaZpravy } from "./zprava-prilohy";
import { ctiParametryZpravy, nactiCitelnouZpravu } from "./zpravy-akce-routes";
import { oznamZmenuKonverzace } from "./zive-udalosti";

interface Hlas {
  userId: string;
  moznost: number;
}

export function slozAnketu(
  radek: Pick<AnketaRow, "moznosti" | "vicOdpovedi" | "konec">,
  hlasy: readonly Hlas[],
  userId: string | null,
  lide: ReadonlyMap<string, ClovekStavu> = new Map(),
): ApiAnketa {
  return {
    moznosti: radek.moznosti.map((text, index) => {
      const proni = hlasy.filter((hlas) => hlas.moznost === index);
      return {
        text,
        hlasu: proni.length,
        kdo: proni
          .flatMap((hlas) => lide.get(hlas.userId.toLowerCase()) ?? [])
          .sort((a, b) => a.jmeno.localeCompare(b.jmeno, "cs")),
      };
    }),
    vicOdpovedi: radek.vicOdpovedi,
    konec: radek.konec === null ? null : radek.konec.toISOString(),
    hlasujicich: new Set(hlasy.map((hlas) => hlas.userId)).size,
    moje: hlasy
      .filter((hlas) => hlas.userId === userId)
      .map((hlas) => hlas.moznost)
      .sort((a, b) => a - b),
  };
}

/** Postgres "undefined_table", also when Drizzle wraps it. */
function chybiTabulka(chyba: unknown): boolean {
  if (typeof chyba !== "object" || chyba === null) return false;
  const { code, cause } = chyba as { code?: unknown; cause?: unknown };
  return code === "42P01" || (cause !== undefined && chybiTabulka(cause));
}

/** Polls of the given messages, keyed by lower-case message id. */
export async function nactiAnkety(
  db: Db,
  druh: DruhZpravy,
  zpravaIds: readonly string[],
  userId: string | null,
): Promise<Map<string, ApiAnketa>> {
  const mapa = new Map<string, ApiAnketa>();
  if (zpravaIds.length === 0) return mapa;
  let radky: AnketaRow[];
  try {
    radky = await db
      .select()
      .from(ankety)
      .where(and(eq(ankety.druh, druh), inArray(ankety.zpravaId, [...zpravaIds])));
  } catch (chyba: unknown) {
    // Before migration 0032 the chat must still load, just without polls.
    if (chybiTabulka(chyba)) return mapa;
    throw chyba;
  }
  if (radky.length === 0) return mapa;
  const hlasy = await db
    .select({ anketaId: anketaHlasy.anketaId, userId: anketaHlasy.userId, moznost: anketaHlasy.moznost })
    .from(anketaHlasy)
    .where(
      inArray(
        anketaHlasy.anketaId,
        radky.map((radek) => radek.id),
      ),
    );
  // Names only for signed-in readers.
  const profily = userId === null ? new Map() : await nactiProfily(db, hlasy.map((hlas) => hlas.userId));
  const lide = new Map<string, ClovekStavu>(
    [...profily].map(([id, profil]) => [
      id,
      { id, jmeno: slozZobrazovaneJmeno(profil), avatarUrl: profil.avatarUrl ?? null },
    ]),
  );
  for (const radek of radky) {
    const jeji = hlasy.filter((hlas) => hlas.anketaId === radek.id);
    mapa.set(radek.zpravaId.toLowerCase(), slozAnketu(radek, jeji, userId, lide));
  }
  return mapa;
}

/** `anketa` from a JSON message body. Null = a plain message. */
export function ctiAnketu(
  nactene: VysledekTelaZpravy,
  otazka: string,
): { ok: true; data: NovaAnketa | null } | { ok: false; chyba: string } {
  if (!nactene.ok || nactene.zdroj !== "json") return { ok: true, data: null };
  const telo: unknown = nactene.telo;
  const surova = typeof telo === "object" && telo !== null ? (telo as Record<string, unknown>)["anketa"] : undefined;
  if (surova === undefined || surova === null) return { ok: true, data: null };
  const spatne = { ok: false, chyba: "Anketa nemá platný tvar." } as const;
  if (typeof surova !== "object") return spatne;
  const { moznosti, vicOdpovedi, trvaniHodin } = surova as Record<string, unknown>;
  if (!Array.isArray(moznosti) || !moznosti.every((moznost): moznost is string => typeof moznost === "string")) {
    return spatne;
  }
  if (typeof vicOdpovedi !== "boolean" || (trvaniHodin !== null && typeof trvaniHodin !== "number")) return spatne;
  return overAnketu(otazka, { moznosti, vicOdpovedi, trvaniHodin });
}

export async function ulozAnketu(db: Db, druh: DruhZpravy, zpravaId: string, anketa: NovaAnketa): Promise<void> {
  await db.insert(ankety).values({
    druh,
    zpravaId,
    moznosti: anketa.moznosti,
    vicOdpovedi: anketa.vicOdpovedi,
    konec: anketa.trvaniHodin === null ? null : new Date(Date.now() + anketa.trvaniHodin * 3_600_000),
  });
}

/** Picked option indexes, or null when they do not fit the poll. */
export function overHlas(telo: unknown, anketa: Pick<AnketaRow, "moznosti" | "vicOdpovedi">): number[] | null {
  const surove = typeof telo === "object" && telo !== null ? (telo as Record<string, unknown>)["moznosti"] : undefined;
  if (!Array.isArray(surove)) return null;
  const vybrane = [...new Set(surove as unknown[])];
  if (
    !vybrane.every(
      (index): index is number =>
        typeof index === "number" && Number.isInteger(index) && index >= 0 && index < anketa.moznosti.length,
    )
  ) {
    return null;
  }
  return !anketa.vicOdpovedi && vybrane.length > 1 ? null : vybrane;
}

export function registrujAnkety(app: Express): void {
  /* Anyone who can read the chat may vote, also where only the leaders write. */
  app.post("/api/diskuze/zprava/:druh/:id/hlas", (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const parametry = ctiParametryZpravy(req);
        if (parametry === null) {
          posliChybu(res, "NENALEZENO", "Anketa nenalezena.");
          return;
        }
        const { uzivatel } = req as AutentizovanyRequest;
        try {
          const db = getDb();
          const zprava = await nactiCitelnouZpravu(db, parametry.druh, parametry.id, uzivatel);
          if (zprava === null || zprava.smazanoAt !== null) {
            posliChybu(res, "NENALEZENO", "Anketa nenalezena.");
            return;
          }
          const vysledek = await db.transaction(async (tx): Promise<"chybi" | "skoncila" | "spatne" | "ok"> => {
            // The lock keeps two quick taps from leaving two votes in a one-answer poll.
            const [anketa] = await tx
              .select()
              .from(ankety)
              .where(and(eq(ankety.druh, parametry.druh), eq(ankety.zpravaId, zprava.id)))
              .for("update");
            if (anketa === undefined) return "chybi";
            if (anketa.konec !== null && anketa.konec.getTime() <= Date.now()) return "skoncila";
            const vybrane = overHlas(req.body as unknown, anketa);
            if (vybrane === null) return "spatne";
            await tx
              .delete(anketaHlasy)
              .where(and(eq(anketaHlasy.anketaId, anketa.id), eq(anketaHlasy.userId, uzivatel.id)));
            if (vybrane.length > 0) {
              await tx
                .insert(anketaHlasy)
                .values(vybrane.map((moznost) => ({ anketaId: anketa.id, userId: uzivatel.id, moznost })));
            }
            return "ok";
          });
          if (vysledek === "skoncila") {
            posliChybu(res, "ZAKAZANO", "Anketa už skončila.");
            return;
          }
          if (vysledek === "spatne") {
            posliChybu(res, "VALIDATION_ERROR", "Vyber platnou možnost.", { moznosti: ["Vyber platnou možnost."] });
            return;
          }
          const anketa = (await nactiAnkety(db, parametry.druh, [zprava.id], uzivatel.id)).get(zprava.id.toLowerCase());
          if (vysledek === "chybi" || anketa === undefined) {
            posliChybu(res, "NENALEZENO", "Anketa nenalezena.");
            return;
          }
          const odpoved: HlasovatResponse = { anketa };
          res.json(odpoved);
          oznamZmenuKonverzace(zprava.klic);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });
}
