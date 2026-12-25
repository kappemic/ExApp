/**
 * Custom chat groups: create, delete, role read/write, and threads.
 */
import { ctiOdpovedNaId, doplnStavZprav, HLASKA_SPATNA_ODPOVED, overOdpoved } from "./zpravy-stav";
import { maVlastniZpravyBezLimitu } from "../../src/shared/mazani-zprav";
import { oznamZmenuKonverzace } from "./zive-udalosti";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import {
  chatSkupinaPrava,
  chatSkupiny,
  skupinaZpravy,
} from "../../drizzle/schema/chat_skupiny";
import { users } from "../../drizzle/schema/users";
import type { ApiKonverzace, ApiZprava, ApiZpravaPriloha } from "../../src/shared/api-types";
import { hlaskaZakazuSmazani, jeAdminUcet } from "../../src/shared/mazani-zprav";
import {
  jeIdSkupiny,
  klicSkupiny,
  muzeCistSkupinu,
  muzePsatDoSkupiny,
  muzeMenitPristupSkupiny,
  muzeSpravovatSkupiny,
  normalizujPravaSkupiny,
  roleZProfilu,
  validujNazevSkupiny,
  type PravoSkupiny,
  type SkupinaRole,
} from "../../src/lib/skupiny-pristup";
import { ctiAnketu } from "./ankety";
import {
  type AutentizovanyRequest,
  type SessionUzivatel,
  vyzadujPrihlaseni,
} from "./auth";
import { posliChybu } from "./chyby";
import { getDb, type Db } from "./db";
import {
  slozAuthorName,
  slozZobrazovaneJmeno,
  smiPoslatZpravu,
  verejnyAvatarUrl,
  type ProfilProJmeno,
} from "./diskuze";
import { nactiPrehledVlaken } from "./prehled-vlaken";
import { nactiProfily } from "./soukrome";
import { ctiStrankuCelehoVlakna, nactiStrankuZprav } from "./strankovani-zprav";
import { ctiR2Nastaveni, FOTKY_NEJSOU_NASTAVENE_ZPRAVA } from "./r2-fotky";
import {
  ChybiUlozistePriloh,
  nactiMapuPriloh,
  nactiTeloZpravy,
  zalozZpravuSPrilohami,
  type PripravenaPriloha,
} from "./zprava-prilohy";
import { prostredi } from "./prostredi";
import { smazKlice, smazSkupinu } from "./r2-uklid";


interface SkupinaRadek {
  id: string;
  nazev: string;
  prava: PravoSkupiny[];
}

function jePravoVstup(
  hodnota: unknown,
): hodnota is { role: string; cist: boolean; psat: boolean } {
  if (typeof hodnota !== "object" || hodnota === null) return false;
  const zaznam = hodnota as Record<string, unknown>;
  return (
    typeof zaznam["role"] === "string" &&
    typeof zaznam["cist"] === "boolean" &&
    typeof zaznam["psat"] === "boolean"
  );
}

function ctiPravaZTela(telo: unknown): PravoSkupiny[] | null {
  if (typeof telo !== "object" || telo === null) return null;
  const surove = (telo as Record<string, unknown>)["prava"];
  if (!Array.isArray(surove) || !surove.every(jePravoVstup)) return null;
  return normalizujPravaSkupiny(surove);
}

async function nactiSkupiny(db: Db): Promise<SkupinaRadek[]> {
  const skupiny = await db.select().from(chatSkupiny).orderBy(asc(chatSkupiny.createdAt));
  const prava = await db.select().from(chatSkupinaPrava);
  return skupiny.map((skupina) => ({
    id: skupina.id,
    nazev: skupina.nazev,
    prava: prava
      .filter((pravo) => pravo.skupinaId === skupina.id)
      .map((pravo) => ({
        role: pravo.role as SkupinaRole,
        cist: pravo.cist,
        psat: pravo.psat,
      })),
  }));
}

function vidiSkupinu(uzivatel: SessionUzivatel, skupina: SkupinaRadek): boolean {
  if (muzeSpravovatSkupiny(uzivatel)) return true;
  return muzeCistSkupinu(roleZProfilu(uzivatel), skupina.prava);
}

async function ulozPrava(db: Db, id: string, prava: readonly PravoSkupiny[]): Promise<void> {
  await db.delete(chatSkupinaPrava).where(eq(chatSkupinaPrava.skupinaId, id));
  if (prava.length === 0) return;
  await db.insert(chatSkupinaPrava).values(
    prava.map((pravo) => ({
      skupinaId: id,
      role: pravo.role,
      cist: pravo.cist,
      psat: pravo.psat,
    })),
  );
}

function naZpravu(
  radek: {
    id: string;
    autorId: string | null;
    autorJmeno: string;
    text: string;
    createdAt: Date;
  },
  autor: ProfilProJmeno | null,
  prilohy: readonly ApiZpravaPriloha[] = [],
): ApiZprava | null {
  if (!(radek.createdAt instanceof Date) || Number.isNaN(radek.createdAt.getTime())) {
    return null;
  }
  return {
    id: radek.id,
    expeditionId: null,
    autorId: radek.autorId,
    authorName: slozAuthorName(autor, radek.autorJmeno),
    authorAvatarUrl: verejnyAvatarUrl(autor?.avatarUrl),
    channel: "skupina",
    text: radek.text,
    prilohy: prilohy.map((priloha) => ({ ...priloha })),
    createdAt: radek.createdAt.toISOString(),
  };
}

/** Visible custom groups, including empty ones, for the conversation list. */
export async function nactiSkupinoveKonverzace(
  db: Db,
  uzivatel: SessionUzivatel,
  precteni: Readonly<Record<string, string>>,
  ucetOd: string | null = null,
): Promise<ApiKonverzace[]> {
  const skupiny = (await nactiSkupiny(db)).filter((skupina) => vidiSkupinu(uzivatel, skupina));
  if (skupiny.length === 0) return [];
  const role = roleZProfilu(uzivatel);
  const cteci = skupiny.filter((skupina) => muzeCistSkupinu(role, skupina.prava));
  const idCtecich = cteci.map((skupina) => skupina.id);
  const posledniRadky =
    idCtecich.length === 0
      ? []
      : await nactiPrehledVlaken(
          db,
          {
            vlakna: sql`(
              SELECT 'skupina:' || id::text AS klic, id AS vazba
              FROM chat_skupiny
              WHERE id IN (${sql.join(idCtecich.map((id) => sql`${id}::uuid`), sql`, `)})
            )`,
            tabulka: sql`skupina_zpravy`,
            sloupec: sql`skupina_id`,
          },
          { viewerId: uzivatel.id, precteni, ucetOd },
        );
  const posledni = new Map(posledniRadky.map((radek) => [radek.klic.toLowerCase(), radek]));
  const profily = await nactiProfily(
    db,
    [...posledni.values()].map((radek) => radek.autorId ?? "").filter((id) => id.length > 0),
  );
  const prilohy = await nactiMapuPriloh(
    db,
    "skupina",
    [...posledni.values()].map((radek) => radek.id),
  );
  const vysledek: ApiKonverzace[] = [];
  for (const skupina of skupiny) {
    const klic = klicSkupiny(skupina.id);
    const muzeCist = muzeCistSkupinu(role, skupina.prava);
    const radek = muzeCist ? posledni.get(klic.toLowerCase()) : undefined;
    const autor =
      radek === undefined || radek.autorId === null
        ? null
        : (profily.get(radek.autorId.toLowerCase()) ?? null);
    const zprava =
      radek === undefined ? null : naZpravu(radek, autor, prilohy.get(radek.id) ?? []);
    vysledek.push({
      key: klic,
      expeditionId: null,
      channel: "skupina",
      nazev: skupina.nazev,
      muzeCist,
      muzePsat: muzePsatDoSkupiny(role, skupina.prava),
      lastMessage: zprava,
      unreadCount: zprava === null ? 0 : (radek?.neprectene ?? 0),
    });
  }
  return vysledek;
}

/** Same read gate as GET /api/diskuze/skupiny/:id/zpravy. */
export async function overCteniZpravSkupiny(
  db: Db,
  uzivatel: SessionUzivatel,
  id: string,
): Promise<"ok" | "nenalezeno" | "zakazano"> {
  if (!jeIdSkupiny(id)) return "nenalezeno";
  const skupina = (await nactiSkupiny(db)).find((polozka) => polozka.id === id);
  if (skupina === undefined || !vidiSkupinu(uzivatel, skupina)) return "nenalezeno";
  if (!muzeCistSkupinu(roleZProfilu(uzivatel), skupina.prava)) return "zakazano";
  return "ok";
}

/** Accounts whose roles may read the group. */
export async function idCtenaruSkupiny(db: Db, id: string): Promise<string[]> {
  const skupina = (await nactiSkupiny(db)).find((polozka) => polozka.id === id);
  if (skupina === undefined) return [];
  const ucty = await db
    .select({ id: users.id, clenstvi: users.clenstvi, funkce: users.funkce, isAdmin: users.isAdmin })
    .from(users);
  return ucty
    .filter((ucet) => {
      const role = roleZProfilu({
        clenstvi: ucet.clenstvi === "aktivni_clen" ? "aktivni_clen" : "clen",
        funkce: ucet.funkce === "vedeni" || ucet.funkce === "rada" ? ucet.funkce : null,
        isAdmin: ucet.isAdmin,
      });
      return muzeCistSkupinu(role, skupina.prava);
    })
    .map((ucet) => ucet.id);
}

export function registrujSkupiny(app: Express): void {
  app.get("/api/diskuze/skupiny", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const uzivatel = (req as AutentizovanyRequest).uzivatel;
          try {
            const db = getDb();
            const spravce = muzeSpravovatSkupiny(uzivatel);
            const role = roleZProfilu(uzivatel);
            const skupiny = (await nactiSkupiny(db))
              .filter((skupina) => vidiSkupinu(uzivatel, skupina))
              .map((skupina) => ({
                id: skupina.id,
                nazev: skupina.nazev,
                muzeCist: muzeCistSkupinu(role, skupina.prava),
                muzePsat: muzePsatDoSkupiny(role, skupina.prava),
                prava: spravce ? skupina.prava : [],
              }));
            res.json({ skupiny, muzeSpravovat: spravce });
          } catch {
            posliChybu(res, "VNITRNI_CHYBA", "Skupiny se nepodařilo načíst.");
          }
        })();
      });
    })();
  });

  app.post("/api/diskuze/skupiny", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const uzivatel = (req as AutentizovanyRequest).uzivatel;
          if (!muzeSpravovatSkupiny(uzivatel)) {
            posliChybu(res, "ZAKAZANO", "Skupiny zakládá jen vedení, rada nebo admin.");
            return;
          }
          const telo: unknown = req.body as unknown;
          const nazevSurovy =
            typeof telo === "object" && telo !== null
              ? (telo as Record<string, unknown>)["nazev"]
              : undefined;
          const nazev = typeof nazevSurovy === "string" ? validujNazevSkupiny(nazevSurovy) : null;
          const prava = ctiPravaZTela(telo);
          if (nazev === null || prava === null) {
            posliChybu(res, "VALIDATION_ERROR", "Zkontroluj název a práva skupiny.", {
              nazev: nazev === null ? ["Název má 1 až 80 znaků."] : [],
              prava: prava === null ? ["Aspoň jedna role musí skupinu číst."] : [],
            });
            return;
          }
          try {
            const db = getDb();
            const id = await db.transaction(async (tx) => {
              const [nova] = await tx
                .insert(chatSkupiny)
                .values({ nazev })
                .returning({ id: chatSkupiny.id });
              if (nova === undefined) throw new Error("prázdný returning");
              await ulozPrava(tx, nova.id, prava);
              return nova.id;
            });
            res.status(201).json({ id, nazev, prava });
          } catch {
            posliChybu(res, "VNITRNI_CHYBA", "Skupinu se nepodařilo založit.");
          }
        })();
      });
    })();
  });

  app.patch("/api/diskuze/skupiny/:id", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const uzivatel = (req as AutentizovanyRequest).uzivatel;
          if (!muzeMenitPristupSkupiny(uzivatel)) {
            posliChybu(res, "ZAKAZANO", "Přístup skupiny mění jen admin.");
            return;
          }
          const id = typeof req.params["id"] === "string" ? req.params["id"] : "";
          if (!jeIdSkupiny(id)) {
            posliChybu(res, "NENALEZENO", "Skupina nenalezena.");
            return;
          }
          const telo: unknown = req.body as unknown;
          const nazevSurovy =
            typeof telo === "object" && telo !== null
              ? (telo as Record<string, unknown>)["nazev"]
              : undefined;
          const nazev = typeof nazevSurovy === "string" ? validujNazevSkupiny(nazevSurovy) : null;
          const prava = ctiPravaZTela(telo);
          if (nazev === null || prava === null) {
            posliChybu(res, "VALIDATION_ERROR", "Zkontroluj název a práva skupiny.", {
              nazev: nazev === null ? ["Název má 1 až 80 znaků."] : [],
              prava: prava === null ? ["Aspoň jedna role musí skupinu číst."] : [],
            });
            return;
          }
          try {
            const db = getDb();
            const upraveno = await db.transaction(async (tx) => {
              const nalezene = await tx
                .update(chatSkupiny)
                .set({ nazev })
                .where(eq(chatSkupiny.id, id))
                .returning({ id: chatSkupiny.id });
              if (nalezene.length === 0) return false;
              await ulozPrava(tx, id, prava);
              return true;
            });
            if (!upraveno) {
              posliChybu(res, "NENALEZENO", "Skupina nenalezena.");
              return;
            }
            res.json({ id, nazev, prava });
          } catch {
            posliChybu(res, "VNITRNI_CHYBA", "Skupinu se nepodařilo upravit.");
          }
        })();
      });
    })();
  });

  app.delete("/api/diskuze/skupiny/:id", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const uzivatel = (req as AutentizovanyRequest).uzivatel;
          if (!muzeSpravovatSkupiny(uzivatel)) {
            posliChybu(res, "ZAKAZANO", "Skupiny maže jen vedení, rada nebo admin.");
            return;
          }
          const id = typeof req.params["id"] === "string" ? req.params["id"] : "";
          if (!jeIdSkupiny(id)) {
            posliChybu(res, "NENALEZENO", "Skupina nenalezena.");
            return;
          }
          try {
            const db = getDb();
            const smazano = await smazSkupinu(db, id);
            if (smazano === null) {
              posliChybu(res, "NENALEZENO", "Skupina nenalezena.");
              return;
            }
            res.json({ ok: true });
            void smazKlice(smazano.klice);
          } catch {
            posliChybu(res, "VNITRNI_CHYBA", "Skupinu se nepodařilo smazat.");
          }
        })();
      });
    })();
  });

  app.get("/api/diskuze/skupiny/:id/zpravy", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const uzivatel = (req as AutentizovanyRequest).uzivatel;
          const id = typeof req.params["id"] === "string" ? req.params["id"] : "";
          if (!jeIdSkupiny(id)) {
            posliChybu(res, "NENALEZENO", "Skupina nenalezena.");
            return;
          }
          const dotaz = ctiStrankuCelehoVlakna(req.query);
          if (!dotaz.ok) {
            posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", dotaz.chybyPoli);
            return;
          }
          try {
            const db = getDb();
            const skupina = (await nactiSkupiny(db)).find((polozka) => polozka.id === id);
            if (skupina === undefined || !vidiSkupinu(uzivatel, skupina)) {
              posliChybu(res, "NENALEZENO", "Skupina nenalezena.");
              return;
            }
            if (!muzeCistSkupinu(roleZProfilu(uzivatel), skupina.prava)) {
              posliChybu(res, "ZAKAZANO", "Do téhle skupiny nemáš přístup.");
              return;
            }
            // Tombstones stay; doplnStavZprav empties them and drops hidden ones.
            const { radky, nextCursor } = await nactiStrankuZprav(
              db,
              skupinaZpravy,
              eq(skupinaZpravy.skupinaId, id),
              dotaz.stranka,
            );
            const profily = await nactiProfily(
              db,
              radky.map((radek) => radek.autorId ?? "").filter((hodnota) => hodnota.length > 0),
            );
            const prilohy = await nactiMapuPriloh(
              db,
              "skupina",
              radky.map((radek) => radek.id),
            );
            const zpravy: ApiZprava[] = [];
            for (const radek of radky) {
              const autor =
                radek.autorId === null
                  ? null
                  : (profily.get(radek.autorId.toLowerCase()) ?? null);
              const zprava = naZpravu(radek, autor, prilohy.get(radek.id) ?? []);
              if (zprava !== null) zpravy.push(zprava);
            }
            res.json({ zpravy: await doplnStavZprav(db, "skupina", zpravy, uzivatel.id), nextCursor });
          } catch {
            posliChybu(res, "VNITRNI_CHYBA", "Zprávy skupiny se nepodařilo načíst.");
          }
        })();
      });
    })();
  });

  app.post("/api/diskuze/skupiny/:id/zpravy", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const uzivatel = (req as AutentizovanyRequest).uzivatel;
          const id = typeof req.params["id"] === "string" ? req.params["id"] : "";
          if (!jeIdSkupiny(id)) {
            posliChybu(res, "NENALEZENO", "Skupina nenalezena.");
            return;
          }
          if (!smiPoslatZpravu(uzivatel.id)) {
            posliChybu(
              res,
              "MOC_POZADAVKU",
              "Posíláš zprávy moc rychle. Počkej chvíli a zkus to znovu.",
            );
            req.destroy();
            return;
          }
          const nactene = await nactiTeloZpravy(req);
          if (!nactene.ok) {
            posliChybu(res, "VALIDATION_ERROR", nactene.hlaska, nactene.chyby);
            return;
          }
          let text = "";
          let soubory: PripravenaPriloha[] = [];
          if (nactene.zdroj === "json") {
            const telo: unknown = nactene.telo;
            const textSurovy =
              typeof telo === "object" && telo !== null
                ? (telo as Record<string, unknown>)["text"]
                : undefined;
            text = typeof textSurovy === "string" ? textSurovy.trim() : "";
            if (text.length < 1 || text.length > 1000) {
              posliChybu(res, "VALIDATION_ERROR", "Zpráva má 1 až 1000 znaků.", {
                text: ["Zpráva má 1 až 1000 znaků."],
              });
              return;
            }
          } else {
            text = nactene.data.text;
            soubory = nactene.data.soubory;
          }
          const anketa = ctiAnketu(nactene, text);
          if (!anketa.ok) {
            posliChybu(res, "VALIDATION_ERROR", anketa.chyba, { anketa: [anketa.chyba] });
            return;
          }
          try {
            const db = getDb();
            const skupina = (await nactiSkupiny(db)).find((polozka) => polozka.id === id);
            if (skupina === undefined) {
              posliChybu(res, "NENALEZENO", "Skupina nenalezena.");
              return;
            }
            if (!muzePsatDoSkupiny(roleZProfilu(uzivatel), skupina.prava)) {
              posliChybu(res, "ZAKAZANO", "Do téhle skupiny smíš jen číst.");
              return;
            }
            const odpovedNaId = await overOdpoved(db, { druh: "skupina", skupinaId: id }, ctiOdpovedNaId(nactene));
            if (odpovedNaId === false) {
              posliChybu(res, "VALIDATION_ERROR", HLASKA_SPATNA_ODPOVED, { odpovedNaId: [HLASKA_SPATNA_ODPOVED] });
              return;
            }
            const profilRadky = await db
              .select({
                jmeno: users.jmeno,
                prijmeni: users.prijmeni,
                discordNick: users.discordNick,
                email: users.email,
                avatarUrl: users.avatarUrl,
              })
              .from(users)
              .where(eq(users.id, uzivatel.id))
              .limit(1);
            const profil = profilRadky[0];
            const jmeno =
              profil === undefined
                ? ""
                : slozZobrazovaneJmeno({
                    jmeno: profil.jmeno,
                    prijmeni: profil.prijmeni,
                    discordNick: profil.discordNick,
                    email: profil.email,
                  });
            const radek = await zalozZpravuSPrilohami(
              ctiR2Nastaveni(prostredi()),
              soubory,
              "skupina",
              db,
              async () => {
                const vlozene = await db
                  .insert(skupinaZpravy)
                  .values({
                    skupinaId: id,
                    autorId: uzivatel.id,
                    autorJmeno: jmeno,
                    text,
                    odpovedNaId,
                  })
                  .returning();
                return vlozene[0];
              },
              anketa.data,
            );
            const mapa = await nactiMapuPriloh(db, "skupina", [radek.id]);
            const zprava = naZpravu(
              radek,
              profil === undefined
                ? null
                : {
                    jmeno: profil.jmeno,
                    prijmeni: profil.prijmeni,
                    discordNick: profil.discordNick,
                    email: profil.email,
                    avatarUrl: profil.avatarUrl,
                  },
              mapa.get(radek.id) ?? [],
            );
            if (zprava === null) {
              posliChybu(res, "VNITRNI_CHYBA", "Zprávu se nepodařilo odeslat.");
              return;
            }
            const [sCitaci] = await doplnStavZprav(db, "skupina", [zprava], uzivatel.id);
            res.status(201).json({ zprava: sCitaci ?? zprava });
            oznamZmenuKonverzace(klicSkupiny(id));
          } catch (chyba: unknown) {
            if (chyba instanceof ChybiUlozistePriloh) {
              posliChybu(res, "FOTKY_NEJSOU_NASTAVENE", FOTKY_NEJSOU_NASTAVENE_ZPRAVA);
              return;
            }
            posliChybu(res, "VNITRNI_CHYBA", "Zprávu se nepodařilo odeslat.");
          }
        })();
      });
    })();
  });

  app.delete("/api/diskuze/skupiny/:id/zpravy/:zpravaId", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const uzivatel = (req as AutentizovanyRequest).uzivatel;
          const id = typeof req.params["id"] === "string" ? req.params["id"] : "";
          const zpravaId = typeof req.params["zpravaId"] === "string" ? req.params["zpravaId"].trim() : "";
          if (!jeIdSkupiny(id) || zpravaId.length === 0) {
            posliChybu(res, "NENALEZENO", "Zpráva nenalezena.");
            return;
          }
          try {
            const db = getDb();
            const skupina = (await nactiSkupiny(db)).find((polozka) => polozka.id === id);
            if (skupina === undefined || !vidiSkupinu(uzivatel, skupina)) {
              posliChybu(res, "NENALEZENO", "Zpráva nenalezena.");
              return;
            }
            const nalezene = await db
              .select()
              .from(skupinaZpravy)
              .where(and(eq(skupinaZpravy.id, zpravaId), eq(skupinaZpravy.skupinaId, id)))
              .limit(1);
            const radek = nalezene[0];
            if (radek === undefined || radek.smazanoAt !== null) {
              posliChybu(res, "NENALEZENO", "Zpráva nenalezena.");
              return;
            }
            const duvod = hlaskaZakazuSmazani({
              jeAdmin: jeAdminUcet(uzivatel),
              jeAutor: radek.autorId !== null && radek.autorId === uzivatel.id,
              bezLimitu: maVlastniZpravyBezLimitu(uzivatel),
              createdAt: radek.createdAt,
            });
            if (duvod !== null) {
              posliChybu(res, "ZAKAZANO", duvod);
              return;
            }
            const smazane = await db
              .update(skupinaZpravy)
              .set({ smazanoAt: new Date() })
              .where(and(eq(skupinaZpravy.id, zpravaId), isNull(skupinaZpravy.smazanoAt)))
              .returning({ id: skupinaZpravy.id });
            if (smazane.length === 0) {
              posliChybu(res, "NENALEZENO", "Zpráva nenalezena.");
              return;
            }
            res.json({ ok: true });
            oznamZmenuKonverzace(klicSkupiny(id));
          } catch {
            posliChybu(res, "VNITRNI_CHYBA", "Zprávu se nepodařilo smazat.");
          }
        })();
      });
    })();
  });
}
