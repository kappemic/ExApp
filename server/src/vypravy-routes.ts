/**
 * Expedition HTTP routes: list, detail, signup, attendance, close. Photos live elsewhere.
 */

import {
  and,
  asc,
  desc,
  count,
  eq,
  inArray,
  ne,
  type SQL,
} from "drizzle-orm";
import {
  type Express,
  type Request,
  type Response,
} from "express";
import {
  randomBytes,
} from "node:crypto";
import type {
  ApiExpedice,
  ApiUcastnik,
  ExpediceDetailResponse,
  ExpediceListResponse,
  OdebratUcastnikaResponse,
  OdejitZNahradnikuResponse,
  OdhlasitResponse,
  PridatSeMeziNahradnikyResponse,
  PrihlasitNaVypravuResponse,
  PridatUcastnikaPoUzavreniResponse,
  SmazatExpediciResponse,
  StavVypravy,
  UcastniciListResponse,
  UpravitExpediciResponse,
  UzavritVypravuResponse,
  VytvoritExpediciResponse,
  VytvoritOznameniResponse,
} from "../../src/shared/api-types";
import {
  stavPodleObsazenosti,
} from "../../src/shared/obsazenost-vypravy";
import {
  VALIDACNI_ZPRAVY,
  OZNAMENI_PATH,
} from "../../src/shared/api-types";
import {
  vyzadujPrihlaseni,
  vyzadujSpravceVyprav,
  type AutentizovanyRequest,
} from "./auth";
import { vyzadujOpravneni } from "./opravneni";
import {
  posliChybu,
  vnitrniChyba,
} from "./chyby";
import {
  ctiVerejnouAdresuAplikace,
  maSmyslHlasitVypravu,
  odkazNaVypravu,
  rozdilVypravyProDiscord,
  sestavEmbedNovaVyprava,
  sestavEmbedOznameni,
  sestavEmbedZmenaVypravy,
  sestavEmbedZrusenaVyprava,
  stavDiscordWebhooku,
} from "./discord";
import { nactiDiscordNastaveni, oznamNaDiscord } from "./discord-nastaveni";
import {
  idPrihlasenych,
  oznamNovouVypravu,
  oznamPosunNahradniku,
  oznamPrihlaseniOrganizatorovi,
  oznamZmenuVypravy,
  oznamZruseniVypravy,
} from "./push";
import { jmenoProDiscord } from "./discord-routes";
import {
  idNahradniku,
  nactiNahradniky,
  obsadMisto,
  ulozUpravuVypravy,
  uvolniMisto,
  vyradNahradnika,
} from "./nahradnici";
import { dnesniDatumYmd } from "./vyprava-termin";
import {
  getDb,
  type Db,
} from "./db";
import {
  validujPridaniUcastnikaPoUzavreni,
  validujUpravuExpedice,
  validujPrihlasku,
  validujOznameni,
  validujUzavreni,
  validujVytvoreniExpedice,
} from "./validace";
import { doplnVzkazy } from "./vzkazy";
import {
  smiPoslatOznameni,
} from "./oznameni-limit";
import {
  smazKlice,
  smazVypravu,
} from "./r2-uklid";
import {
  lzeDoplnitArchiv,
} from "./vyprava-termin";
import {
  clenove,
} from "../../drizzle/schema/clenove";
import {
  expeditions,
} from "../../drizzle/schema/expeditions";
import type {
  ExpeditionRow,
} from "../../drizzle/schema/expeditions";
import {
  participants,
} from "../../drizzle/schema/participants";
import {
  users,
} from "../../drizzle/schema/users";
import {
  verejnyAvatarUrl,
} from "./diskuze";
import {
  nactiCestaSnimky,
} from "./cesta-snimky-routes";
import {
  dochazkaKryjePrihlasky,
  nactiMapuNahledu,
  nactiPoctyUcastniku,
  sNahledFotkaId,
  synchronizujPocet,
  toApiExpedice,
  toApiUcastnik,
  vytvorSlugExpedice,
} from "./vypravy";

import {
  MAX_POKUSU_KOD,
  ctiCeleCisloQuery,
  ctiIdVypravy,
  jeUnikatniKolize,
} from "./bff-sdilene";

/** DB řádek + čerstvý COUNT (místo cache sloupce). Nevalidní → null. */
export function apiExpediceSPoctem(
  radek: ExpeditionRow,
  pocet: number,
): ApiExpedice | null {
  const zaklad = toApiExpedice({ ...radek, kapacitaPrihlaseno: pocet });
  if (zaklad === null) return null;
  return {
    ...zaklad,
    kapacita: { prihlaseno: pocet, celkem: radek.kapacitaCelkem },
  };
}

/** Sign-off push for the organiser. Reads the name after the response, never throws. */
async function oznamOdhlaseni(
  vyprava: ExpeditionRow,
  ucastnikId: string,
  pocet: number,
): Promise<void> {
  try {
    const radky = await getDb()
      .select({ jmeno: users.jmeno, prijmeni: users.prijmeni, email: users.email })
      .from(users)
      .where(eq(users.id, ucastnikId))
      .limit(1);
    const radek = radky[0];
    const jmeno =
      radek === undefined
        ? ""
        : `${radek.jmeno} ${radek.prijmeni}`.trim().replace(/\s+/g, " ") || radek.email;
    await oznamPrihlaseniOrganizatorovi({
      akce: "odhlaseni",
      vyprava,
      ucastnikId,
      jmeno,
      pocet,
    });
  } catch {
    /* Best effort. */
  }
}

/** Unknown participant id is an empty list, never a 500. */
function posliPrazdnySeznamVyprav(
  res: Response,
  page: number | undefined,
  pageSize: number | undefined,
): void {
  if (page === undefined || pageSize === undefined) {
    const telo: ExpediceListResponse = { expedice: [] };
    res.json(telo);
    return;
  }
  const telo: ExpediceListResponse = {
    expedice: [],
    pagination: { page, pageSize, totalItems: 0, totalPages: 1 },
  };
  res.json(telo);
}

export function registrujVypravy(app: Express): void {
  /* ------------------------------------------------------------------ */
  /* GET /api/expeditions — čtení z DB jen pro přihlášené (Krok 3 + Krok 2 */
  /* query dle kontraktu: ?stav=proběhlá = historie, ?page&pageSize).      */
  /* Autoritativní zdroj: tabulka `expeditions`, řazeno datem.             */
  /* Bez query = vše bez `pagination`; s page/pageSize = stránka +         */
  /* `pagination`. Nikdy mocky ani snapshot — prázdná DB vrátí prázdné     */
  /* pole (UI pak ukáže prázdný stav). Nevalidní řádek se přeskočí.     */
  /* ------------------------------------------------------------------ */

  app.get("/api/expeditions", (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => void (async (): Promise<void> => {
      try {
        const dotaz = req.query as {
          stav?: unknown;
          page?: unknown;
          pageSize?: unknown;
          ucastnik?: unknown;
        };
        let stav: StavVypravy | undefined;
        if (dotaz.stav !== undefined) {
          if (
            dotaz.stav !== "volno" &&
            dotaz.stav !== "skoro plno" &&
            dotaz.stav !== "proběhlá"
          ) {
            posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", {
              stav: ["Neznámý stav výpravy."],
            });
            return;
          }
          stav = dotaz.stav;
        }

        let page: number | undefined;
        let pageSize: number | undefined;
        if (dotaz.page !== undefined || dotaz.pageSize !== undefined) {
          const cistePage =
            dotaz.page === undefined ? 1 : ctiCeleCisloQuery(dotaz.page);
          const cistePageSize =
            dotaz.pageSize === undefined
              ? 20
              : ctiCeleCisloQuery(dotaz.pageSize);
          if (
            cistePage === null ||
            cistePageSize === null ||
            cistePage < 1 ||
            cistePageSize < 1 ||
            cistePageSize > 100
          ) {
            posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", {
              page: ["Stránkování musí být kladná čísla (pageSize nejvýš 100)."],
            });
            return;
          }
          page = cistePage;
          pageSize = cistePageSize;
        }

        const db = getDb();
        let idVyprav: string[] | undefined;
        if (dotaz.ucastnik !== undefined) {
          const surovyUcastnik = dotaz.ucastnik;
          const textUcastnika =
            typeof surovyUcastnik === "string" ? surovyUcastnik.trim() : "";
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(textUcastnika)) {
            posliPrazdnySeznamVyprav(res, page, pageSize);
            return;
          }
          const vazby = await db
            .select({ expeditionId: participants.expeditionId })
            .from(participants)
            .where(eq(participants.userId, textUcastnika));
          idVyprav = [...new Set(vazby.map((vazba) => vazba.expeditionId))];
          if (idVyprav.length === 0) {
            posliPrazdnySeznamVyprav(res, page, pageSize);
            return;
          }
        }
        // History reads newest first, so the oldest records sit on the last page.
        const poradi =
          stav === "proběhlá"
            ? desc(expeditions.datum)
            : asc(expeditions.datum);
        const filtry: SQL[] = [];
        if (stav !== undefined) filtry.push(eq(expeditions.stav, stav));
        if (idVyprav !== undefined) filtry.push(inArray(expeditions.id, idVyprav));
        const kde = filtry.length > 0 ? and(...filtry) : undefined;
        let radky;
        let totalItemsSql: number | null = null;
        if (page !== undefined && pageSize !== undefined) {
          const offset = (page - 1) * pageSize;
          const pocet =
            kde === undefined
              ? await db.select({ hodnota: count() }).from(expeditions)
              : await db
                  .select({ hodnota: count() })
                  .from(expeditions)
                  .where(kde);
          const surovy = pocet[0]?.hodnota ?? 0;
          totalItemsSql = typeof surovy === "number" ? surovy : Number(surovy);
          radky =
            kde === undefined
              ? await db
                  .select()
                  .from(expeditions)
                  .orderBy(poradi)
                  .limit(pageSize)
                  .offset(offset)
              : await db
                  .select()
                  .from(expeditions)
                  .where(kde)
                  .orderBy(poradi)
                  .limit(pageSize)
                  .offset(offset);
        } else {
          radky =
            kde === undefined
              ? await db.select().from(expeditions).orderBy(poradi)
              : await db
                  .select()
                  .from(expeditions)
                  .where(kde)
                  .orderBy(poradi);
        }
        const nahledy = await nactiMapuNahledu(
          db,
          radky.map((radek) => radek.id),
        );
        const pocty = await nactiPoctyUcastniku(
          db,
          radky.map((radek) => radek.id),
        );
        const vysledek: ApiExpedice[] = [];
        for (const radek of radky) {
          const pocet = pocty.get(radek.id) ?? 0;
          const api = apiExpediceSPoctem(radek, pocet);
          if (api !== null) vysledek.push(sNahledFotkaId(api, nahledy));
        }
        if (page === undefined || pageSize === undefined) {
          const telo: ExpediceListResponse = { expedice: vysledek };
          res.json(telo);
          return;
        }
        const totalItems = totalItemsSql ?? vysledek.length;
        const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
        const telo: ExpediceListResponse = {
          expedice: vysledek,
          pagination: { page, pageSize, totalItems, totalPages },
        };
        res.json(telo);
      } catch {
        if (!res.headersSent) {
          posliChybu(res, "VNITRNI_CHYBA", "Něco se pokazilo. Zkus to prosím později.");
        }
      }
    })());
  });

  /* ------------------------------------------------------------------ */
  /* Krok 3b — Expedice CRUD + účast + uzavření (kontrakt api-types §8).   */
  /* Matice: POST/PATCH/DELETE detailu + PATCH /uzavrit + správa účastníků */
  /* po uzavření = dual-guard (admin nebo aktivní člen);                   */
  /* GET detail i účast (seznam / prihlasit / odhlasit) = USER.            */
  /* Kapacita je vždy `kapacita_celkem` vs COUNT řádků v `participants`.   */
  /* Uzavření nastaví `stav: "proběhlá"` + zapíše docházku. Chyby vždy     */
  /* jen ApiErrorResponse (posliChybu). Pozor na závod dvou přihlášek —     */
  /* duplicitu jistí UNIQUE v DB (23505 → 409 UZ_PRIHLASEN).               */
  /* ------------------------------------------------------------------ */

  interface ExpediceDetail {
    expedice: ApiExpedice;
    ucastnici: ApiUcastnik[];
    pocet: number;
  }

  /**
   * Výprava + účastníci s denormalizovaným `jmeno` (users → celé jméno,
   * clenove → plné jméno). Neznámá výprava / nevalidní řádek → null.
   */
  async function nactiExpediciSDetailem(
    db: Db,
    id: string,
  ): Promise<ExpediceDetail | null> {
    const nalezene = await db
      .select()
      .from(expeditions)
      .where(eq(expeditions.id, id))
      .limit(1);
    const radek = nalezene[0];
    if (radek === undefined) return null;

    const prihlasky = await db
      .select()
      .from(participants)
      .where(eq(participants.expeditionId, id))
      .orderBy(asc(participants.createdAt));

    const userIds = [
      ...new Set(
        prihlasky
          .map((polozka) => polozka.userId)
          .filter((hodnota): hodnota is string => hodnota !== null),
      ),
    ];
    const clenIds = [
      ...new Set(
        prihlasky
          .map((polozka) => polozka.clenId)
          .filter((hodnota): hodnota is string => hodnota !== null),
      ),
    ];
    const jmena = new Map<string, string>();
    const avatary = new Map<string, string | null>();
    if (userIds.length > 0) {
      const ucty = await db
        .select()
        .from(users)
        .where(inArray(users.id, userIds));
      for (const ucet of ucty) {
        const cele = `${ucet.jmeno} ${ucet.prijmeni}`.trim().replace(/\s+/g, " ");
        jmena.set(`user:${ucet.id}`, cele.length > 0 ? cele : ucet.email);
        avatary.set(ucet.id, verejnyAvatarUrl(ucet.avatarUrl));
      }
    }
    if (clenIds.length > 0) {
      const clenoveRadky = await db
        .select()
        .from(clenove)
        .where(inArray(clenove.id, clenIds));
      for (const clen of clenoveRadky) jmena.set(`clen:${clen.id}`, clen.jmeno);
    }

    const ucastnici: ApiUcastnik[] = [];
    for (const prihlaska of prihlasky) {
      const klic =
        prihlaska.userId !== null
          ? `user:${prihlaska.userId}`
          : prihlaska.clenId !== null
            ? `clen:${prihlaska.clenId}`
            : null;
      const api = toApiUcastnik(
        prihlaska,
        klic === null ? "" : (jmena.get(klic) ?? ""),
        prihlaska.userId === null ? null : (avatary.get(prihlaska.userId) ?? null),
      );
      if (api !== null) ucastnici.push(api);
    }

    const expedice = apiExpediceSPoctem(radek, prihlasky.length);
    if (expedice === null) return null;
    const nahledy = await nactiMapuNahledu(db, [id]);
    expedice.nahledFotkaId = nahledy.get(id) ?? null;
    // Krok 20: veřejný detail nese i ušlé kilometry výpravy (expedice-level,
    // takže je vidí i ti, kdo na ní nebyli). null = administrace ještě
    // nedopsala kilometry. Nové pole je aditivní — klient si ho volí.
    expedice.km = typeof radek.km === "number" ? radek.km : null;
    expedice.prevyseniM =
      typeof radek.prevyseniM === "number" ? radek.prevyseniM : null;
    expedice.trasaPolyline =
      typeof radek.trasaPolyline === "string" ? radek.trasaPolyline : null;
    expedice.stravaActivityId =
      typeof radek.stravaActivityId === "string" && radek.stravaActivityId.length > 0
        ? radek.stravaActivityId
        : null;
    return { expedice, ucastnici, pocet: prihlasky.length };
  }

  /* ------------------------------------------------------------------ */
  /* Fáze 5 — Discord notifikace (fail-open, observabilita bez secretů).   */
  /* Volá se VŽDY až po odeslání odpovědi (201/200), nikdy před ní —       */
  /* Discord nesmí blokovat ani shodit request aplikace. Bez nastaveného   */
  /* webhooku je to tichý skip se strukturovaným warn logem (událost       */
  /* `discord_preskocen`); selhání odeslání hlásí `discord_neodeslano`.    */
  /* Log nese jen event + zdroj + důvod — nikdy URL webhooku, tělo         */
  /* zprávy ani jiný secret.                                               */
  /* ------------------------------------------------------------------ */

  /** Řádek `expeditions` → tvar pro porovnání a hlášení na Discord. */
  function vypravaProPorovnani(
    radek: ExpeditionRow,
  ): { nazev: string; datum: string; datumDo: string | null; sraz: string; stav: string } {
    return {
      nazev: radek.nazev,
      datum: typeof radek.datum === "string" ? radek.datum.slice(0, 10) : "",
      datumDo: typeof radek.datumDo === "string" ? radek.datumDo.slice(0, 10) : null,
      sraz: radek.sraz,
      stav: radek.stav,
    };
  }

  /* POST /api/expeditions — dual-guard (admin nebo aktivní člen). → 201. */
  app.post("/api/expeditions", (req: Request, res: Response) => {
    vyzadujSpravceVyprav(req, res, () => {
      void (async (): Promise<void> => {
        const overeni = validujVytvoreniExpedice(req.body as unknown);
        if (!overeni.uspech || overeni.data === null) {
          posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", overeni.chybyPoli);
          return;
        }
        const vstup = overeni.data;
        const ucetId = (req as AutentizovanyRequest).uzivatel.id;
        try {
          const db = getDb();
          for (let pokus = 0; pokus < MAX_POKUSU_KOD; pokus += 1) {
            const id = vytvorSlugExpedice(
              vstup.nazev,
              randomBytes(4).toString("hex"),
            );
            let zalozena: { radek: ExpeditionRow; pocet: number };
            try {
              // The trip and its organiser's sign-up are saved together.
              zalozena = await db.transaction(async (tx) => {
                const [novy] = await tx
                  .insert(expeditions)
                  .values({
                    id,
                    nazev: vstup.nazev,
                    datum: vstup.datum,
                    datumDo: vstup.datumDo,
                    sraz: vstup.sraz,
                    popis: vstup.popis,
                    trasaOdkaz: vstup.trasaOdkaz,
                    kapacitaCelkem: vstup.kapacitaCelkem,
                    kapacitaPrihlaseno: 0,
                    stav: stavPodleObsazenosti(vstup.kapacitaCelkem, 0),
                    organizatorId: ucetId,
                  })
                  .returning();
                if (novy === undefined) throw new Error("prázdný returning");
                // A new trip is empty, so the organiser always fits (capacity 0 means unlimited).
                await tx.insert(participants).values({
                  expeditionId: id,
                  userId: ucetId,
                  clenId: null,
                  status: "prihlasen",
                });
                return { radek: novy, pocet: await synchronizujPocet(tx, id) };
              });
            } catch (chyba) {
              if (jeUnikatniKolize(chyba)) continue;
              throw chyba;
            }
            const { radek, pocet } = zalozena;
            const api = apiExpediceSPoctem(
              {
                ...radek,
                kapacitaPrihlaseno: pocet,
                stav: stavPodleObsazenosti(vstup.kapacitaCelkem, pocet),
              },
              pocet,
            );
            if (api === null) throw new Error("nevalidní řádek po insertu");
            const telo: VytvoritExpediciResponse = { expedice: api };
            res.status(201).json(telo);
            // Push na zařízení nezávisí na přepínači Discordu.
            // Kdo výpravu založil, ten ji pořádá (organizatorId výše).
            const porada = await jmenoProDiscord(db, ucetId);
            void oznamNovouVypravu({
              id,
              nazev: vstup.nazev,
              datum: vstup.datum,
              datumDo: vstup.datumDo,
              porada,
              autorId: ucetId,
            });
            // Discord až PO odpovědi — fail-open, mrtvý Discord nikdy
            // neshodí 201 (viz oznamNaDiscord).
            if (vstup.oznamitNaDiscordu) {
              void oznamNaDiscord(
                db,
                "novaVyprava",
                sestavEmbedNovaVyprava({
                  nazev: vstup.nazev,
                  datum: vstup.datum,
                  datumDo: vstup.datumDo,
                  porada,
                  popis: vstup.popis,
                  kapacitaCelkem: vstup.kapacitaCelkem,
                  odkaz: odkazNaVypravu(id, ctiVerejnouAdresuAplikace()),
                }),
              );
            }
            return;
          }
          vnitrniChyba(res);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* POST /api/oznameni — guard `akceOznameni` (nastavuje hlavní admin). Důležitá
     oznámení z PRD §2.5: validace nazev 3–120 + text 1–2000, pak embed na
     Discord stejným fail-open kanálem jako nová výprava. → 201. */
  app.post(OZNAMENI_PATH, (req: Request, res: Response) => {
    vyzadujOpravneni("akceOznameni", "Oznámení teď nemůžeš posílat.")(req, res, () => {
      void (async (): Promise<void> => {
        const overeni = validujOznameni(req.body as unknown);
        if (!overeni.uspech || overeni.data === null) {
          posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", overeni.chybyPoli);
          return;
        }
        const ucetId = (req as AutentizovanyRequest).uzivatel.id;
        if (!smiPoslatOznameni(ucetId)) {
          posliChybu(res, "MOC_POZADAVKU", "Oznámení jde poslat nejvýš pětkrát za hodinu.");
          return;
        }
        // Fail-open jako u výpravy: odpověď 201 nesmí záviset na Discordu.
        const db = getDb();
        const naDiscord =
          stavDiscordWebhooku() === "nastaveny" && (await nactiDiscordNastaveni(db)).oznameni;
        const telo: VytvoritOznameniResponse = { ok: true, naDiscord };
        res.status(201).json(telo);
        if (!naDiscord) return;
        const { nazev, text } = overeni.data;
        void jmenoProDiscord(db, ucetId).then((autor) =>
          oznamNaDiscord(db, "oznameni", sestavEmbedOznameni({ nazev, text, autor })),
        );
      })();
    });
  });

  /* GET /api/expeditions/:id — USER detail pro modal. */
  app.get("/api/expeditions/:id", (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => void (async (): Promise<void> => {
      const id = ctiIdVypravy(req);
      if (id.length === 0) {
        posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
        return;
      }
      try {
        const db = getDb();
        const detail = await nactiExpediciSDetailem(db, id);
        if (detail === null) {
          posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
          return;
        }
        const snimky = await nactiCestaSnimky(db, id);
        const telo: ExpediceDetailResponse = {
          expedice: detail.expedice,
          cestaTam: snimky.cestaTam,
          cestaZpet: snimky.cestaZpet,
        };
        res.json(telo);
      } catch {
        vnitrniChyba(res);
      }
    })());
  });

  /* PATCH /api/expeditions/:id — dual-guard, parciální. `stav` tudy nejde. */
  app.patch("/api/expeditions/:id", (req: Request, res: Response) => {
    vyzadujSpravceVyprav(req, res, () => {
      void (async (): Promise<void> => {
        const overeni = validujUpravuExpedice(req.body as unknown);
        if (!overeni.uspech || overeni.data === null) {
          posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", overeni.chybyPoli);
          return;
        }
        const id = ctiIdVypravy(req);
        if (id.length === 0) {
          posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
          return;
        }
        const vstup = overeni.data;
        try {
          const db = getDb();
          const nalezene = await db
            .select()
            .from(expeditions)
            .where(eq(expeditions.id, id))
            .limit(1);
          const stavajici = nalezene[0];
          if (stavajici === undefined) {
            posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
            return;
          }
          const zmeny: {
            nazev?: string;
            datum?: string;
            datumDo?: string | null;
            sraz?: string;
            popis?: string;
            trasaOdkaz?: string;
            kapacitaCelkem?: number;
          } = {};
          if (vstup.nazev !== undefined) zmeny.nazev = vstup.nazev;
          if (vstup.datum !== undefined) zmeny.datum = vstup.datum;
          if (vstup.datumDo !== undefined) zmeny.datumDo = vstup.datumDo;
          if (vstup.sraz !== undefined) zmeny.sraz = vstup.sraz;
          if (vstup.popis !== undefined) zmeny.popis = vstup.popis;
          if (vstup.trasaOdkaz !== undefined) zmeny.trasaOdkaz = vstup.trasaOdkaz;
          if (vstup.kapacitaCelkem !== undefined) {
            zmeny.kapacitaCelkem = vstup.kapacitaCelkem;
          }

          // Rozsah od–do proti existujícímu řádku (validace zná jen patch).
          const stavajiciOd: string =
            typeof stavajici.datum === "string"
              ? stavajici.datum.slice(0, 10)
              : "";
          const stavajiciDo: string | null =
            stavajici.datumDo === null
              ? null
              : typeof stavajici.datumDo === "string"
                ? stavajici.datumDo.slice(0, 10)
                : null;
          const efektOd: string = vstup.datum ?? stavajiciOd;
          const efektDo: string | null =
            vstup.datumDo !== undefined ? vstup.datumDo : stavajiciDo;
          if (efektDo !== null && efektOd.length > 0 && efektDo < efektOd) {
            posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", {
              datumDo: ["Konec výpravy nesmí být před jejím začátkem."],
            });
            return;
          }

          const ulozeno = await ulozUpravuVypravy(db, id, zmeny);
          if (ulozeno === "malaKapacita") {
            posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", {
              kapacitaCelkem: ["Kapacita nemůže být menší než počet přihlášených."],
            });
            return;
          }
          if (ulozeno === null) {
            posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
            return;
          }
          const { radek, pocet, posunuti } = ulozeno;
          const api = apiExpediceSPoctem(radek, pocet);
          if (api === null) {
            vnitrniChyba(res);
            return;
          }
          const telo: UpravitExpediciResponse = { expedice: api };
          res.json(telo);
          void oznamPosunNahradniku([{ expeditionId: id, userIds: posunuti }]);
          // Změna názvu, termínu nebo srazu jde na Discord až po odpovědi.
          const zmenyProDiscord = rozdilVypravyProDiscord(
            vypravaProPorovnani(stavajici),
            vypravaProPorovnani(radek),
          );
          const maSmyslHlasit = maSmyslHlasitVypravu(
            vypravaProPorovnani(radek),
            dnesniDatumYmd(),
          );
          if (zmenyProDiscord.length > 0 && maSmyslHlasit) {
            // Přihlášení se o změně dozví vždy, přepínač platí jen pro Discord.
            void oznamZmenuVypravy({
              id,
              nazev: api.nazev,
              zmeny: zmenyProDiscord,
              autorId: (req as AutentizovanyRequest).uzivatel.id,
            });
          }
          if (
            vstup.oznamitNaDiscordu !== false &&
            zmenyProDiscord.length > 0 &&
            maSmyslHlasit
          ) {
            void oznamNaDiscord(
              db,
              "zmenaVypravy",
              sestavEmbedZmenaVypravy({
                nazev: api.nazev,
                zmeny: zmenyProDiscord,
                odkaz: odkazNaVypravu(id, ctiVerejnouAdresuAplikace()),
              }),
            );
          }
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* DELETE /api/expeditions/:id — dual-guard, maže i účastníky (CASCADE). */
  app.delete("/api/expeditions/:id", (req: Request, res: Response) => {
    vyzadujSpravceVyprav(req, res, () => {
      void (async (): Promise<void> => {
        const id = ctiIdVypravy(req);
        if (id.length === 0) {
          posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
          return;
        }
        try {
          const db = getDb();
          // Účastníci zmizí kaskádou s výpravou, push je potřebuje předem.
          const prihlaseni = await idPrihlasenych(id).catch(() => []);
          const cekajici = await idNahradniku(db, id).catch(() => []);
          const smazano = await smazVypravu(db, id);
          if (smazano === null) {
            posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
            return;
          }
          const smazana = smazano.vyprava;
          void smazKlice(smazano.klice);
          const telo: SmazatExpediciResponse = { ok: true };
          res.json(telo);
          // Smazání výpravy, která ještě neproběhla, je pro členy zrušení.
          const zrusena = vypravaProPorovnani(smazana);
          if (maSmyslHlasitVypravu(zrusena, dnesniDatumYmd())) {
            void oznamNaDiscord(db, "zrusenaVyprava", sestavEmbedZrusenaVyprava(zrusena));
            void oznamZruseniVypravy({
              nazev: zrusena.nazev,
              datum: zrusena.datum,
              datumDo: zrusena.datumDo,
              prijemci: [...prihlaseni, ...cekajici],
              autorId: (req as AutentizovanyRequest).uzivatel.id,
            });
          }
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* GET /api/expeditions/:id/ucastnici — USER i ADMIN. Bez session → 401. */
  app.get("/api/expeditions/:id/ucastnici", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const id = ctiIdVypravy(req);
          if (id.length === 0) {
            posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
            return;
          }
          try {
            const db = getDb();
            const detail = await nactiExpediciSDetailem(db, id);
            if (detail === null) {
              posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
              return;
            }
            const nahradnici = await nactiNahradniky(db, detail.expedice);
            const telo: UcastniciListResponse = {
              ucastnici: await doplnVzkazy(
                db,
                detail.ucastnici,
                detail.expedice.organizatorId,
                (req as AutentizovanyRequest).uzivatel.id,
              ),
              expedice: detail.expedice,
              ...(nahradnici === null ? {} : { nahradnici }),
            };
            res.json(telo);
          } catch {
            vnitrniChyba(res);
          }
        })();
      });
    })();
  });

  /* POST /api/expeditions/:id/prihlasit — přihlášení sebe (USER). → 201. */
  app.post("/api/expeditions/:id/prihlasit", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const id = ctiIdVypravy(req);
          if (id.length === 0) {
            posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
            return;
          }
          const overeni = validujPrihlasku(req.body);
          if (!overeni.uspech || overeni.data === null) {
            posliChybu(res, "VALIDATION_ERROR", overeni.chybyPoli["vzkaz"]?.[0] ?? "Zkontroluj zvýrazněná pole.", overeni.chybyPoli);
            return;
          }
          const { vzkaz } = overeni.data;
          try {
            const db = getDb();
            const uzivatel = (req as AutentizovanyRequest).uzivatel;
            const nalezene = await db
              .select()
              .from(expeditions)
              .where(eq(expeditions.id, id))
              .limit(1);
            const radek = nalezene[0];
            if (radek === undefined) {
              posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
              return;
            }
            if (
              lzeDoplnitArchiv({
                stav: radek.stav,
                datum: radek.datum,
                datumDo: radek.datumDo,
              })
            ) {
              posliChybu(
                res,
                "VYPRAVA_UZAVRENA",
                "Termín už skončil. Přihlásit se nejde.",
              );
              return;
            }
            const moje = await db
              .select()
              .from(participants)
              .where(
                and(
                  eq(participants.expeditionId, id),
                  eq(participants.userId, uzivatel.id),
                ),
              )
              .limit(1);
            if (moje.length > 0) {
              posliChybu(
                res,
                "UZ_PRIHLASEN",
                "Na tuhle výpravu už jsi přihlášený.",
              );
              return;
            }
            const prihlaseni = await obsadMisto(db, id, uzivatel.id, false, vzkaz);
            if (prihlaseni.stav === "kolize") {
              posliChybu(
                res,
                "UZ_PRIHLASEN",
                "Na tuhle výpravu už jsi přihlášený.",
              );
              return;
            }
            if (prihlaseni.stav !== "prihlasen") {
              posliChybu(res, "KAPACITA_PLNA", "Výprava je už plná.");
              return;
            }

            const vlozenyId: string = prihlaseni.id;
            const vlozenyCas: Date = prihlaseni.createdAt;

            const novyPocet = prihlaseni.pocet;
            const api = apiExpediceSPoctem(
              { ...radek, kapacitaPrihlaseno: novyPocet },
              novyPocet,
            );
            const ja = await db
              .select()
              .from(users)
              .where(eq(users.id, uzivatel.id))
              .limit(1);
            const mujRadek = ja[0];
            const celeJmeno =
              mujRadek === undefined
                ? uzivatel.email
                : `${mujRadek.jmeno} ${mujRadek.prijmeni}`
                    .trim()
                    .replace(/\s+/g, " ") || mujRadek.email;
            const ucastnik = toApiUcastnik(
              {
                id: vlozenyId,
                expeditionId: id,
                userId: uzivatel.id,
                clenId: null,
                status: "prihlasen",
                createdAt: vlozenyCas,
              },
              celeJmeno,
              verejnyAvatarUrl(mujRadek?.avatarUrl),
            );
            if (api === null || ucastnik === null) {
              vnitrniChyba(res);
              return;
            }
            const telo: PrihlasitNaVypravuResponse = {
              ucastnik,
              expedice: api,
            };
            res.status(201).json(telo);
            void oznamPrihlaseniOrganizatorovi({
              akce: "prihlaseni",
              vyprava: radek,
              ucastnikId: uzivatel.id,
              jmeno: celeJmeno,
              pocet: novyPocet,
              vzkaz,
            });
          } catch {
            vnitrniChyba(res);
          }
        })();
      });
    })();
  });

  /* DELETE /api/expeditions/:id/odhlasit — odhlášení sebe (USER).         */
  /* Idempotentní: bez přihlášky stále 200 `{ ok: true }` (ne 404).        */
  app.delete("/api/expeditions/:id/odhlasit", (req: Request, res: Response) => {
    void (async (): Promise<void> => {
      await vyzadujPrihlaseni(req, res, () => {
        void (async (): Promise<void> => {
          const id = ctiIdVypravy(req);
          if (id.length === 0) {
            posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
            return;
          }
          try {
            const db = getDb();
            const uzivatel = (req as AutentizovanyRequest).uzivatel;
            const nalezene = await db
              .select()
              .from(expeditions)
              .where(eq(expeditions.id, id))
              .limit(1);
            const radek = nalezene[0];
            if (radek === undefined) {
              posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
              return;
            }
            if (
              lzeDoplnitArchiv({
                stav: radek.stav,
                datum: radek.datum,
                datumDo: radek.datumDo,
              })
            ) {
              posliChybu(
                res,
                "VYPRAVA_UZAVRENA",
                "Termín už skončil. Odhlásit se nejde.",
              );
              return;
            }
            const uvolneno = await uvolniMisto(db, id, { userId: uzivatel.id });
            const novyPocet = uvolneno?.pocet ?? (await synchronizujPocet(db, id));
            const api = apiExpediceSPoctem(
              { ...radek, kapacitaPrihlaseno: novyPocet },
              novyPocet,
            );
            if (api === null) {
              vnitrniChyba(res);
              return;
            }
            const telo: OdhlasitResponse = { ok: true, expedice: api };
            res.json(telo);
            if (uvolneno !== null) {
              void oznamOdhlaseni(radek, uzivatel.id, novyPocet);
              void oznamPosunNahradniku([{ expeditionId: id, userIds: uvolneno.posunuti }]);
            }
          } catch {
            vnitrniChyba(res);
          }
        })();
      });
    })();
  });

  /* POST /api/expeditions/:id/nahradnici — zařazení sebe do pořadníku (USER).  */
  /* Když se mezitím uvolnilo místo, člověk ho rovnou dostane.                  */
  app.post("/api/expeditions/:id/nahradnici", (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        const id = ctiIdVypravy(req);
        const uzivatel = (req as AutentizovanyRequest).uzivatel;
        try {
          const db = getDb();
          const [radek] = await db.select().from(expeditions).where(eq(expeditions.id, id)).limit(1);
          if (radek === undefined) {
            posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
            return;
          }
          if (lzeDoplnitArchiv(radek)) {
            posliChybu(res, "VYPRAVA_UZAVRENA", "Termín už skončil. Přihlásit se nejde.");
            return;
          }
          const vysledek = await obsadMisto(db, id, uzivatel.id, true);
          if (vysledek.stav === "kolize") {
            posliChybu(res, "UZ_PRIHLASEN", "Na tuhle výpravu už jsi přihlášený.");
            return;
          }
          if (vysledek.stav === "plno") {
            posliChybu(res, "KAPACITA_PLNA", "Výprava je už plná.");
            return;
          }
          const telo: PridatSeMeziNahradnikyResponse = { stav: vysledek.stav };
          res.status(201).json(telo);
          if (vysledek.stav === "prihlasen") {
            void oznamPrihlaseniOrganizatorovi({
              akce: "prihlaseni",
              vyprava: radek,
              ucastnikId: uzivatel.id,
              jmeno: await jmenoProDiscord(db, uzivatel.id),
              pocet: vysledek.pocet,
            });
          }
        } catch {
          if (!res.headersSent) vnitrniChyba(res);
        }
      })();
    });
  });

  /* DELETE /api/expeditions/:id/nahradnici — odchod z pořadníku (USER). Idempotentní. */
  app.delete("/api/expeditions/:id/nahradnici", (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      void (async (): Promise<void> => {
        try {
          await vyradNahradnika(getDb(), ctiIdVypravy(req), (req as AutentizovanyRequest).uzivatel.id);
          const telo: OdejitZNahradnikuResponse = { ok: true };
          res.json(telo);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* PATCH /api/expeditions/:id/uzavrit — dual-guard (+ docházka).        */
  /* Nastaví `stav: "proběhlá"` + přepíše statusy účastníků. Opakované     */
  /* uzavření → 409 VYPRAVA_UZAVRENA. Neznámé `ucastnikId` → 422.          */
  app.patch("/api/expeditions/:id/uzavrit", (req: Request, res: Response) => {
    vyzadujSpravceVyprav(req, res, () => {
      void (async (): Promise<void> => {
        const overeni = validujUzavreni(req.body as unknown);
        if (!overeni.uspech || overeni.data === null) {
          posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", overeni.chybyPoli);
          return;
        }
        const id = ctiIdVypravy(req);
        if (id.length === 0) {
          posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
          return;
        }
        try {
          const db = getDb();
          const nalezene = await db
            .select()
            .from(expeditions)
            .where(eq(expeditions.id, id))
            .limit(1);
          const radek = nalezene[0];
          if (radek === undefined) {
            posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
            return;
          }
          if (radek.stav === "proběhlá") {
            posliChybu(
              res,
              "VYPRAVA_UZAVRENA",
              "Tahle výprava je už uzavřená.",
            );
            return;
          }
          const prihlasky = await db
            .select({ id: participants.id })
            .from(participants)
            .where(eq(participants.expeditionId, id));
          const zname = prihlasky.map((polozka) => polozka.id);
          const dodane = overeni.data.dochazka.map((zaznam) => zaznam.ucastnikId);
          const znameMnozina = new Set(zname);
          const patriVsechny = dodane.every((id) => znameMnozina.has(id));
          if (!patriVsechny) {
            posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", {
              dochazka: [VALIDACNI_ZPRAVY.dochazkaNeznamyUcastnik],
            });
            return;
          }
          if (!dochazkaKryjePrihlasky(zname, dodane)) {
            posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", {
              dochazka: [VALIDACNI_ZPRAVY.dochazkaNeuplna],
            });
            return;
          }
          const { dochazka } = overeni.data;
          // All or nothing: a trip must not close with half of the attendance saved.
          const uzavreno = await db.transaction(async (tx) => {
            const zmenene = await tx
              .update(expeditions)
              .set({ stav: "proběhlá" })
              .where(and(eq(expeditions.id, id), ne(expeditions.stav, "proběhlá")))
              .returning({ id: expeditions.id });
            if (zmenene.length === 0) return false;
            for (const zaznam of dochazka) {
              await tx
                .update(participants)
                .set({ status: zaznam.status })
                .where(eq(participants.id, zaznam.ucastnikId));
            }
            await synchronizujPocet(tx, id);
            return true;
          });
          if (!uzavreno) {
            posliChybu(res, "VYPRAVA_UZAVRENA", "Tahle výprava je už uzavřená.");
            return;
          }
          const detail = await nactiExpediciSDetailem(db, id);
          if (detail === null) {
            vnitrniChyba(res);
            return;
          }
          const telo: UzavritVypravuResponse = {
            expedice: detail.expedice,
            ucastnici: detail.ucastnici,
          };
          res.json(telo);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* ------------------------------------------------------------------ */
  /* Dodatečná správa účastníků po uzavření — varianta A (jen ADMIN).      */
  /* POST /:id/ucastnici přidá userId XOR clenId (status default           */
  /* `ucastnil_se`), DELETE /:id/ucastnici/:ucastnikId odebere. Funguje    */
  /* i u `stav: "proběhlá"` (na rozdíl od POST /prihlasit), kapacita se    */
  /* nekontroluje — nikdy KAPACITA_PLNA. Duplicita UNIQUE (23505) → 409    */
  /* UZ_PRIHLASEN, neznámé userId/clenId → 404 NENALEZENO, neznámé         */
  /* ucastnikId (i opakovaný DELETE) → 404. PATCH /uzavrit výše se nemění. */
  /* ------------------------------------------------------------------ */

  /** `:ucastnikId` z cesty — prázdné → volající vrátí 404 NENALEZENO. */
  function ctiIdUcastnika(req: Request): string {
    const surova: unknown = (req.params as Record<string, unknown>)["ucastnikId"];
    return typeof surova === "string" ? surova.trim() : "";
  }

  /* POST /api/expeditions/:id/ucastnici — dual-guard, i po proběhlá. → 201. */
  app.post("/api/expeditions/:id/ucastnici", (req: Request, res: Response) => {
    vyzadujSpravceVyprav(req, res, () => {
      void (async (): Promise<void> => {
        const overeni = validujPridaniUcastnikaPoUzavreni(req.body as unknown);
        if (!overeni.uspech || overeni.data === null) {
          posliChybu(res, "VALIDATION_ERROR", "Zkontroluj zvýrazněná pole.", overeni.chybyPoli);
          return;
        }
        const id = ctiIdVypravy(req);
        if (id.length === 0) {
          posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
          return;
        }
        const vstup = overeni.data;
        try {
          const db = getDb();
          const nalezene = await db
            .select()
            .from(expeditions)
            .where(eq(expeditions.id, id))
            .limit(1);
          if (nalezene[0] === undefined) {
            posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
            return;
          }
          // Stav se záměrně nekontroluje — jde to i po proběhlá.
          // Kapacita se po uzavření nekontroluje — nikdy KAPACITA_PLNA.
          // Existence userId/clenId se ověřuje nad DB (404), jméno pak
          // denormalizuje nactiExpediciSDetailem z čerstvých řádků.
          if (vstup.userId !== null) {
            const ucty = await db
              .select({ id: users.id })
              .from(users)
              .where(eq(users.id, vstup.userId))
              .limit(1);
            if (ucty[0] === undefined) {
              posliChybu(res, "NENALEZENO", "Uživatel nenalezen.");
              return;
            }
          } else if (vstup.clenId !== null) {
            const clenoveRadky = await db
              .select({ id: clenove.id })
              .from(clenove)
              .where(eq(clenove.id, vstup.clenId))
              .limit(1);
            if (clenoveRadky[0] === undefined) {
              posliChybu(res, "NENALEZENO", "Člen nenalezen.");
              return;
            }
          }

          let vlozenyId: string | null = null;
          try {
            const vlozene = await db
              .insert(participants)
              .values({
                expeditionId: id,
                userId: vstup.userId,
                clenId: vstup.clenId,
                status: vstup.status,
              })
              .returning({ id: participants.id });
            const prvni = vlozene[0];
            if (prvni === undefined) throw new Error("prázdný returning");
            vlozenyId = prvni.id;
          } catch (chyba) {
            if (jeUnikatniKolize(chyba)) {
              posliChybu(
                res,
                "UZ_PRIHLASEN",
                "Tenhle účastník už je na výpravě přihlášený.",
              );
              return;
            }
            throw chyba;
          }

          if (vstup.userId !== null) await vyradNahradnika(db, id, vstup.userId);
          await synchronizujPocet(db, id);
          const detail = await nactiExpediciSDetailem(db, id);
          if (detail === null || vlozenyId === null) {
            vnitrniChyba(res);
            return;
          }
          const ucastnik = detail.ucastnici.find(
            (polozka) => polozka.id === vlozenyId,
          );
          if (ucastnik === undefined) {
            vnitrniChyba(res);
            return;
          }
          const telo: PridatUcastnikaPoUzavreniResponse = {
            ucastnik,
            expedice: detail.expedice,
          };
          res.status(201).json(telo);
        } catch {
          vnitrniChyba(res);
        }
      })();
    });
  });

  /* DELETE /api/expeditions/:id/ucastnici/:ucastnikId — dual-guard. → 200. */
  app.delete(
    "/api/expeditions/:id/ucastnici/:ucastnikId",
    (req: Request, res: Response) => {
      vyzadujSpravceVyprav(req, res, () => {
        void (async (): Promise<void> => {
          const id = ctiIdVypravy(req);
          const ucastnikId = ctiIdUcastnika(req);
          if (id.length === 0) {
            posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
            return;
          }
          if (ucastnikId.length === 0) {
            posliChybu(res, "NENALEZENO", "Účastník nenalezen.");
            return;
          }
          try {
            const db = getDb();
            const vyprava = await db
              .select({ id: expeditions.id })
              .from(expeditions)
              .where(eq(expeditions.id, id))
              .limit(1);
            if (vyprava.length === 0) {
              posliChybu(res, "NENALEZENO", "Výprava nenalezena.");
              return;
            }
            // Stav se záměrně nekontroluje — jde to i po proběhlá.
            const uvolneno = await uvolniMisto(db, id, { ucastnikId });
            if (uvolneno === null) {
              posliChybu(res, "NENALEZENO", "Účastník nenalezen.");
              return;
            }
            void oznamPosunNahradniku([{ expeditionId: id, userIds: uvolneno.posunuti }]);
            const detail = await nactiExpediciSDetailem(db, id);
            if (detail === null) {
              vnitrniChyba(res);
              return;
            }
            const telo: OdebratUcastnikaResponse = {
              ok: true,
              expedice: detail.expedice,
            };
            res.json(telo);
          } catch {
            vnitrniChyba(res);
          }
        })();
      });
    },
  );
}
