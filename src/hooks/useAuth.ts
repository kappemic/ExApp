import { apiBase } from "../lib/api-base";
import { OBECNA_CHYBA, ctiJsonTelo } from "../lib/api-odpoved";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode,
} from "react";
import type {
  Clenstvi,
  ClenskyProfil,
  Funkce,
  Role,
} from "../config/roles";
import {
  mapujRoliNaProfil,
  roleKoduNeboClen,
  smiNastavitRoliKodu,
  type RoleKodu,
} from "../config/roles";
import { nactiOpravneni } from "../lib/opravneni-api";
import {
  KLICE_OPRAVNENI,
  VYCHOZI_OPRAVNENI,
  opravneniProUroven,
  splnujeUroven,
  urovenProfilu,
  type MojeOpravneni,
  type OpravneniNastaveni,
} from "../shared/api-types";
import {
  jeAuthAdmin,
  type ApiErrorBody,
  type ApiUser,
  type AuthRole,
} from "../shared/api-types";
import {
  ADMIN_CODES_PATH,
  LOGIN_PATH,
  ME_PATH,
  OBNOVA_HESLA_PATH,
  OVERENI_KODU_PATH,
  REGISTER_PATH,
  VALIDACE,
  VALIDACNI_ZPRAVY,
  jeApiChyba,
  normalizujKod,
} from "../shared/api-types";
import { normalizujTelefon } from "../shared/telefon";
import { vyhodnotSession, type OdpovedBackendu } from "../lib/session-overeni";
import { maSpojeni, oznamSpojeni, sledujSpojeni } from "../lib/spojeni";
import {
  KLIC_UCTU,
  cekaOdhlaseni,
  jeApiUser,
  nactiUcet,
  nastavCekaOdhlaseni,
  nastavTrvalost,
  prevezmiData,
  smazSoukromaData,
  smazUcet,
  ulozUcet,
  zmenilSeUcet,
} from "../lib/ulozeny-ucet";

/**
 * useAuth — auth vrstva nad tenkým BFF (kontrakt dle src/shared/api-types.ts).
 *
 * - Je-li nastaveno `VITE_API_BASE_URL`, jde register / login / me /
 *   generujKod na backend (`POST /api/register`, `POST /api/login`,
 *   `GET /api/me`, `POST /api/admin/codes`, `POST /api/logout`).
 *   Session drží httpOnly cookie (credentials: include) — zdrojem pravdy
 *   je server.
 * - Výpadek není odhlášení. Když backend neodpoví (síť, timeout, 5xx), platí
 *   naposledy ověřený účet z telefonu (`lib/ulozeny-ucet.ts`), session se
 *   ověří po návratu spojení a odhlásí až skutečná 401. Kopie slouží jen
 *   k zobrazení, práva drží guard na serveru. Přihlášení, registrace a kódy
 *   bez spojení nejdou.
 * - Jen bez nakonfigurovaného backendu jede vše z lokálního demo úložiště:
 *   - uživatelé → `exapp-demo-uzivatele` (vč. hesla — jen demo, server hashuje)
 *   - session → `exapp-demo-session` (userId, obdoba GET /me)
 *   - kódy → `exapp-demo-kody` (kod, createdAt, expiresAt = +10 min)
 * - API chyba (4xx/422) znamená „server je zdrojem pravdy" → zobrazí se
 *   a na demo se NEpadá (jinak by např. 401 u demo-účtu mátlo).
 * - Kódy nemají list endpoint: `kody` jsou lokální cache vytvořených kódů
 *   (server `poznamka` neukládá — vracíme tu z požadavku).
 */

export interface DemoKod {
  id: string;
  kod: string;
  createdAt: string;
  expiresAt: string;
  poznamka: string | null;
  /** Role, se kterou se podle kódu založí účet. */
  role: RoleKodu;
}

export interface RegistraceVstup {
  jmeno: string;
  prijmeni?: string;
  email: string;
  heslo: string;
  telefon?: string | null;
  discordNick?: string | null;
  /** Škola — nepovinná; prázdná se normalizuje na "". Max 120 znaků. */
  skola?: string;
  /** Třída — nepovinná; prázdná se normalizuje na "". Max 120 znaků. */
  trida?: string;
  kod: string;
}

export interface PrihlaseniVstup {
  email: string;
  heslo: string;
  /** true = cookie na 7 dní. Jinak session cookie. */
  zustat?: boolean;
}

export type VysledekOvereniKodu =
  | { ok: true; expiresAt: string; role: RoleKodu }
  | { ok: false; chyba: string };

export type PoleRegistrace =
  | "jmeno"
  | "prijmeni"
  | "email"
  | "heslo"
  | "telefon"
  | "discordNick"
  | "skola"
  | "trida"
  | "kod";
export type PolePrihlaseni = "email" | "heslo";
export type PoleObnovy = PolePrihlaseni | "kod";

export interface AuthVysledek<TPole extends string> {
  uspech: boolean;
  /** Česky, vhodné k přímému zobrazení (role="alert"). */
  chyba: string | null;
  chybyPoli: Partial<Record<TPole, string>>;
}

/** Demo-only digest so localStorage never keeps the password itself. */
async function hashDemoHesla(heslo: string): Promise<string> {
  const data = new TextEncoder().encode(heslo);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(digest), (bajt) =>
    bajt.toString(16).padStart(2, "0"),
  ).join("");
  return `sha256:${hex}`;
}

interface DemoUserRecord {
  id: string;
  jmeno: string;
  prijmeni?: string;
  email: string;
  telefon?: string | null;
  discordNick?: string | null;
  /** Škola — nepovinná (trim; prázdná → ""). */
  skola?: string;
  /** Třída — nepovinná (trim; prázdná → ""). */
  trida?: string;
  // Demo-only digest. The real server stores bcrypt and this value never leaves the browser store as plaintext.
  heslo: string;
  role: Role;
  authRole: AuthRole;
  /** 3D trio — aditivně optional; staré záznamy migruje load (viz níže). */
  clenstvi?: Clenstvi;
  funkce?: Funkce;
  isAdmin?: boolean;
  isSuperadmin?: boolean;
  createdAt: string;
  updatedAt: string;
}

const USERS_KEY = "exapp-demo-uzivatele";
const SESSION_KEY = "exapp-demo-session";
const CODES_KEY = "exapp-demo-kody";

/** Znaky kódu: bez 0/O/1/I — lidsky přepisovatelné (kontrakt api-types). */
const KOD_ZNAKY = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const KOD_REGEX = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DESET_MINUT_MS = 10 * 60 * 1000;

function bezpecneCti(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function bezpecnePis(key: string, hodnota: string): boolean {
  try {
    window.localStorage.setItem(key, hodnota);
    return true;
  } catch {
    // Privátní režim — stav držíme jen v paměti volajícího.
    return false;
  }
}

function noveId(): string {
  try {
    return window.crypto.randomUUID();
  } catch {
    return `demo-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
  }
}

function nahodnyKod(existujici: Set<string>): string {
  for (let pokus = 0; pokus < 12; pokus += 1) {
    let kod = "";
    try {
      const buf = new Uint32Array(VALIDACE.kodDelka);
      window.crypto.getRandomValues(buf);
      for (let i = 0; i < VALIDACE.kodDelka; i += 1) {
        kod += KOD_ZNAKY[buf[i] % KOD_ZNAKY.length];
      }
    } catch {
      for (let i = 0; i < VALIDACE.kodDelka; i += 1) {
        kod += KOD_ZNAKY[Math.floor(Math.random() * KOD_ZNAKY.length)];
      }
    }
    if (!existujici.has(kod)) return kod;
  }
  return `X${Date.now().toString(36).toUpperCase().replace(/[^A-Z2-9]/g, "K").slice(-7)}`;
}

function parseUzivatele(): DemoUserRecord[] {
  const raw = bezpecneCti(USERS_KEY);
  if (raw === null) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data
      .filter(
        (z): z is DemoUserRecord =>
          typeof z === "object" &&
          z !== null &&
          typeof (z as DemoUserRecord).email === "string",
      )
      .map(migrujDemoZaznam);
  } catch {
    return [];
  }
}

function ctiKodyRaw(): DemoKod[] {
  const raw = bezpecneCti(CODES_KEY);
  if (raw === null) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const hranice = Date.now() - 24 * 60 * 60 * 1000;
    const vysledek: DemoKod[] = [];
    for (const zaznam of data) {
      if (typeof zaznam !== "object" || zaznam === null) continue;
      const kandidat = zaznam as {
        id?: unknown;
        kod?: unknown;
        createdAt?: unknown;
        expiresAt?: unknown;
        poznamka?: unknown;
        role?: unknown;
      };
      if (
        typeof kandidat.id !== "string" ||
        typeof kandidat.kod !== "string" ||
        typeof kandidat.expiresAt !== "string" ||
        typeof kandidat.createdAt !== "string" ||
        !Number.isFinite(Date.parse(kandidat.createdAt)) ||
        Date.parse(kandidat.createdAt) <= hranice
      ) {
        continue;
      }
      // Migrace: staré záznamy mohou nést usedAt/usedBy — ignorují se.
      vysledek.push({
        id: kandidat.id,
        kod: kandidat.kod,
        createdAt: kandidat.createdAt,
        expiresAt: kandidat.expiresAt,
        poznamka:
          typeof kandidat.poznamka === "string" ? kandidat.poznamka : null,
        role: roleKoduNeboClen(kandidat.role),
      });
    }
    return vysledek;
  } catch {
    return [];
  }
}

function jePlatnyKod(kod: DemoKod, ted: number): boolean {
  return Date.parse(kod.expiresAt) > ted;
}

/**
 * Purge expirovaných kódů — maže je z úložiště,
 * ne jen schovává. Volá se při loadu, při generování a intervalem.
 */
function purgeExpirovanychKodu(): DemoKod[] {
  const ted = Date.now();
  const raw = ctiKodyRaw();
  const platne = raw.filter((k) => jePlatnyKod(k, ted));
  if (platne.length !== raw.length) {
    bezpecnePis(CODES_KEY, JSON.stringify(platne));
  }
  return platne;
}

/** Rozdělí legacy „Jméno Příjmení" na dvě části (první token = jméno, zbytek = příjmení). */
function rozdelCeleJmeno(cele: string): { jmeno: string; prijmeni?: string } {
  const casti = cele.trim().split(/\s+/).filter((c) => c.length > 0);
  if (casti.length <= 1) return { jmeno: cele.trim() };
  return { jmeno: casti[0], prijmeni: casti.slice(1).join(" ") };
}

function jeUlozeneClenstvi(hodnota: unknown): hodnota is Clenstvi {
  return hodnota === "clen" || hodnota === "aktivni_clen";
}

function jeUlozenaFunkce(hodnota: unknown): hodnota is Funkce {
  return hodnota === null || hodnota === "vedeni" || hodnota === "rada";
}

/**
 * Migrace starých demo záznamů při loadu (jen v paměti, bez přepisu klíče —
 * staré demo bez tria se tak nerozbije). Chybějící trio se dopočítá
 * z `role` přes `mapujRoliNaProfil`; `isAdmin` padá na staré
 * `authRole === "ADMIN"`.
 */
function migrujDemoZaznam(zaznam: DemoUserRecord): DemoUserRecord {
  const profil: ClenskyProfil = mapujRoliNaProfil(zaznam.role);
  const clenstvi: Clenstvi = jeUlozeneClenstvi(zaznam.clenstvi)
    ? zaznam.clenstvi
    : profil.clenstvi;
  const funkce: Funkce =
    zaznam.funkce === undefined
      ? profil.funkce
      : jeUlozenaFunkce(zaznam.funkce)
        ? zaznam.funkce
        : profil.funkce;
  const superadminPriznak: boolean =
    typeof zaznam.isSuperadmin === "boolean"
      ? zaznam.isSuperadmin
      : zaznam.authRole === "SUPERADMIN";
  // Superadmin is always an admin (DB CHECK: is_superadmin implies is_admin).
  const adminPriznak: boolean =
    superadminPriznak ||
    (typeof zaznam.isAdmin === "boolean"
      ? zaznam.isAdmin
      : jeAuthAdmin(zaznam.authRole)
        ? true
        : profil.isAdmin);
  if (
    zaznam.clenstvi === clenstvi &&
    zaznam.funkce === funkce &&
    zaznam.isAdmin === adminPriznak &&
    zaznam.isSuperadmin === superadminPriznak
  ) {
    return zaznam;
  }
  return {
    ...zaznam,
    clenstvi,
    funkce,
    isAdmin: adminPriznak,
    isSuperadmin: superadminPriznak,
  };
}

function verejnyProfil(zaznam: DemoUserRecord): ApiUser {
  const ulozenePrijmeni = zaznam.prijmeni?.trim() ?? "";
  let jmeno = zaznam.jmeno;
  let prijmeni: string | undefined =
    ulozenePrijmeni.length > 0 ? ulozenePrijmeni : undefined;
  // Zpětná kompatibilita: staré záznamy nesou „Jméno Příjmení" v jednom poli.
  if (prijmeni === undefined && jmeno.trim().includes(" ")) {
    const rozdelene = rozdelCeleJmeno(jmeno);
    jmeno = rozdelene.jmeno;
    prijmeni = rozdelene.prijmeni;
  }
  // Trio s fallbackem ze starého `role` (migrované záznamy ho už nesou).
  const profil: ClenskyProfil = mapujRoliNaProfil(zaznam.role);
  const isSuperadmin: boolean =
    typeof zaznam.isSuperadmin === "boolean"
      ? zaznam.isSuperadmin
      : zaznam.authRole === "SUPERADMIN";
  const isAdmin: boolean =
    isSuperadmin ||
    (typeof zaznam.isAdmin === "boolean"
      ? zaznam.isAdmin
      : jeAuthAdmin(zaznam.authRole)
        ? true
        : profil.isAdmin);
  return {
    id: zaznam.id as ApiUser["id"],
    email: zaznam.email,
    jmeno,
    prijmeni,
    telefon: zaznam.telefon ?? null,
    discordNick: zaznam.discordNick ?? null,
    role: zaznam.role,
    authRole: zaznam.authRole,
    clenstvi: jeUlozeneClenstvi(zaznam.clenstvi)
      ? zaznam.clenstvi
      : profil.clenstvi,
    funkce:
      zaznam.funkce === undefined
        ? profil.funkce
        : jeUlozenaFunkce(zaznam.funkce)
          ? zaznam.funkce
          : profil.funkce,
    isAdmin,
    isSuperadmin,
    stravaId: null,
    createdAt: zaznam.createdAt,
    updatedAt: zaznam.updatedAt,
  };
}

function validujJmeno(jmeno: string): string | null {
  const ciste = jmeno.trim();
  if (ciste.length === 0) return VALIDACNI_ZPRAVY.jmenoPovinne;
  if (ciste.length < VALIDACE.jmenoMinDelka) return VALIDACNI_ZPRAVY.jmenoKratke;
  if (ciste.length > VALIDACE.jmenoMaxDelka) return VALIDACNI_ZPRAVY.jmenoDlouhe;
  return null;
}

function validujPrijmeni(hodnota?: string | null): string | null {
  const ciste = (hodnota ?? "").trim();
  if (ciste.length === 0) return null;
  if (ciste.length < VALIDACE.prijmeniMinDelka)
    return VALIDACNI_ZPRAVY.prijmeniKratke;
  if (ciste.length > VALIDACE.prijmeniMaxDelka)
    return VALIDACNI_ZPRAVY.prijmeniDlouhe;
  return null;
}

function validujEmail(email: string): string | null {
  const cisty = email.trim();
  if (cisty.length === 0) return VALIDACNI_ZPRAVY.emailPovinny;
  if (!EMAIL_REGEX.test(cisty)) return VALIDACNI_ZPRAVY.emailNeplatny;
  return null;
}

function validujHeslo(heslo: string): string | null {
  if (heslo.length === 0) return VALIDACNI_ZPRAVY.hesloPovinne;
  if (heslo.length < VALIDACE.hesloMinDelka) return VALIDACNI_ZPRAVY.hesloKratke;
  if (heslo.length > VALIDACE.hesloMaxDelka) return VALIDACNI_ZPRAVY.hesloDlouhe;
  return null;
}

/** Optional phone: empty is fine, otherwise a valid number stored as E.164. */
function validujTelefon(hodnota?: string | null): string | null {
  const cisty = (hodnota ?? "").trim();
  if (cisty.length === 0) return null;
  if (cisty.length > VALIDACE.telefonMaxDelka)
    return VALIDACNI_ZPRAVY.telefonDlouhy;
  const vysledek = normalizujTelefon(cisty);
  if (!vysledek.ok) return VALIDACNI_ZPRAVY.telefonNeplatny;
  return null;
}

function validujDiscordNick(hodnota?: string | null): string | null {
  const cisty = (hodnota ?? "").trim();
  if (cisty.length === 0) return null;
  if (cisty.length > VALIDACE.discordNickMaxDelka)
    return VALIDACNI_ZPRAVY.discordNickDlouhy;
  return null;
}

/**
 * Nepovinná škola / třída — zrcadlí server (server/src/validace.ts
 * `overSkolaTrida`): chybějící / prázdná / whitespace → OK (""),
 * jinak trim; delší než 120 → česká chyba pole.
 */
function validujSkolu(hodnota?: string | null): string | null {
  const cista = (hodnota ?? "").trim();
  if (cista.length === 0) return null;
  if (cista.length > VALIDACE.skolaMaxDelka)
    return VALIDACNI_ZPRAVY.skolaDlouha;
  return null;
}

function validujTridu(hodnota?: string | null): string | null {
  const cista = (hodnota ?? "").trim();
  if (cista.length === 0) return null;
  if (cista.length > VALIDACE.tridaMaxDelka)
    return VALIDACNI_ZPRAVY.tridaDlouha;
  return null;
}

/** Prázdný nepovinný řetězec normalizuje na null (kontrakt api-types). */
function normalizujNepovinny(hodnota?: string | null): string | null {
  const cista = (hodnota ?? "").trim();
  return cista.length === 0 ? null : cista;
}

function validujTvarKodu(kod: string): string | null {
  const cisty = normalizujKod(kod);
  if (cisty.length === 0) return VALIDACNI_ZPRAVY.kodPovinny;
  if (cisty.length !== VALIDACE.kodDelka || !KOD_REGEX.test(cisty)) {
    return VALIDACNI_ZPRAVY.kodNeplatnyTvar;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Backend-first vrstva (tenký BFF). Žádný secret — jen VITE_API_BASE_URL. */
/* ------------------------------------------------------------------ */

/** Základ BFF z veřejného `VITE_API_BASE_URL`. Prázdný = offline/demo režim. */


function jeOvereniKodu(
  telo: unknown,
): telo is { platny: true; expiresAt: string; role?: unknown } {
  if (typeof telo !== "object" || telo === null) return false;
  const kandidat = telo as { platny?: unknown; expiresAt?: unknown; role?: unknown };
  return kandidat.platny === true && typeof kandidat.expiresAt === "string";
}

function hlaskaOvereni(telo: unknown): string {
  if (!jeApiChyba(telo)) return VALIDACNI_ZPRAVY.kodNeznamy;
  const kod = telo.error.details?.["kod"];
  if (Array.isArray(kod) && typeof kod[0] === "string") return kod[0];
  return telo.error.message;
}

/** Po téhle době se start bez odpovědi opře o uložený účet, ověření běží dál. */
const CEKANI_NA_OVERENI_MS = 4000;
/** Visící `GET /api/me` se vzdá, aby se dalo zkusit znovu. */
const LIMIT_OVERENI_MS = 15_000;
/** Jak často se bez spojení zkouší session ověřit. */
const OPAKOVANI_OVERENI_MS = 20_000;

const BEZ_SPOJENI_PRIHLASENI =
  "Nejde se spojit se serverem. Přihlášení potřebuje připojení k internetu.";
const BEZ_SPOJENI =
  "Nejde se spojit se serverem. Zkus to znovu, až budeš online.";
const JEN_SE_SERVEREM = "Tohle v ukázce bez serveru nejde.";
const BEZ_SPOJENI_REGISTRACE =
  "Nejde se spojit se serverem. Registrace potřebuje připojení k internetu.";
const BEZ_SPOJENI_KOD =
  "Nejde se spojit se serverem. Kód ověřím, až budeš online.";
const BEZ_SPOJENI_NOVY_KOD =
  "Nejde se spojit se serverem. Kód půjde vytvořit, až budeš online.";

/**
 * Jednotné volání BFF se session cookie. Rozlišuje „backend není nastavený“
 * (demo) od „nastavený je, ale neodpověděl“. Odpověď i chybová znamená,
 * že zdrojem pravdy je server.
 */
async function volejBackend(
  cesta: string,
  metoda: "GET" | "POST" | "DELETE",
  payload?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<OdpovedBackendu> {
  const zaklad = apiBase();
  if (zaklad.length === 0) return { druh: "neni" };
  try {
    const odpoved = await fetch(`${zaklad}${cesta}`, {
      method: metoda,
      credentials: "include",
      headers:
        payload === undefined
          ? { Accept: "application/json" }
          : {
              "Content-Type": "application/json",
              Accept: "application/json",
            },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal,
    });
    const telo = await ctiJsonTelo(odpoved);
    return { druh: "odpoved", status: odpoved.status, telo };
  } catch {
    return { druh: "sit" };
  }
}

/** Volání bez těla s časovým limitem, vypršení se bere jako výpadek sítě. */
async function volejSLimitem(
  cesta: string,
  metoda: "GET" | "POST",
): Promise<OdpovedBackendu> {
  const zruseni = new AbortController();
  const casovac = setTimeout(() => zruseni.abort(), LIMIT_OVERENI_MS);
  try {
    return await volejBackend(cesta, metoda, undefined, zruseni.signal);
  } finally {
    clearTimeout(casovac);
  }
}

let probihajiciOdhlaseni: Promise<boolean> | null = null;

/**
 * Smaže serverovou cookie. Bez spojení to zůstane na později. Běží nejvýš
 * jednou: opožděná odpověď by jinak smazala cookie nového přihlášení.
 */
function dokonciOdhlaseni(): Promise<boolean> {
  probihajiciOdhlaseni ??= (async (): Promise<boolean> => {
    const odpoved = await volejSLimitem("/api/logout", "POST");
    const hotovo = odpoved.druh === "odpoved" && odpoved.status === 200;
    if (hotovo) nastavCekaOdhlaseni(false);
    return hotovo;
  })().finally(() => {
    probihajiciOdhlaseni = null;
  });
  return probihajiciOdhlaseni;
}

/**
 * Vytáhne `ApiUser` z odpovědi: register/login vrací `{ user }`,
 * me vrací profil přímo. Jinak `null` (neočekávaný tvar).
 * Chybějící trio doplní fallbackem ze starého `role`
 * (aditivní kontrakt: trio je optional).
 */
function ctiUsera(telo: unknown): ApiUser | null {
  if (typeof telo !== "object" || telo === null) return null;
  const kandidat = telo as Record<string, unknown>;
  if ("user" in kandidat) {
    const uzivatel = kandidat["user"];
    return jeApiUser(uzivatel) ? doplnTrio(uzivatel) : null;
  }
  return jeApiUser(telo) ? doplnTrio(telo) : null;
}

/** Chybějící trio v `ApiUser` dopočítá ze starého `role` (bez přepisu). */
function doplnTrio(uzivatel: ApiUser): ApiUser {
  const isSuperadmin: boolean =
    uzivatel.isSuperadmin === true || uzivatel.authRole === "SUPERADMIN";
  const profil: ClenskyProfil = mapujRoliNaProfil(uzivatel.role);
  // SUPERADMIN must pass every isAdmin gate (expeditions, codes, photos).
  const isAdmin: boolean =
    isSuperadmin ||
    (uzivatel.isAdmin ??
      (jeAuthAdmin(uzivatel.authRole) ? true : profil.isAdmin));
  if (
    uzivatel.clenstvi !== undefined &&
    uzivatel.funkce !== undefined &&
    uzivatel.isAdmin === isAdmin &&
    uzivatel.isSuperadmin === isSuperadmin
  ) {
    return uzivatel;
  }
  return {
    ...uzivatel,
    clenstvi: uzivatel.clenstvi ?? profil.clenstvi,
    funkce: uzivatel.funkce ?? profil.funkce,
    isAdmin,
    isSuperadmin,
  };
}

/** Validace vytvořeného kódu z backendu; `poznamka` doplníme z požadavku. */
function ctiKod(telo: unknown, poznamka: string | null): DemoKod | null {
  if (typeof telo !== "object" || telo === null) return null;
  const kandidat = telo as Record<string, unknown>;
  if (
    typeof kandidat["id"] !== "string" ||
    typeof kandidat["kod"] !== "string" ||
    typeof kandidat["createdAt"] !== "string" ||
    typeof kandidat["expiresAt"] !== "string"
  ) {
    return null;
  }
  return {
    id: kandidat["id"] as string,
    kod: kandidat["kod"] as string,
    createdAt: kandidat["createdAt"] as string,
    expiresAt: kandidat["expiresAt"] as string,
    poznamka,
    role: roleKoduNeboClen(kandidat["role"]),
  };
}

/** První česká hláška pro dané pole z `details` (VALIDATION_ERROR). */
function prvniHlaska(details: Record<string, string[]>, pole: string): string | null {
  const seznam = details[pole];
  if (seznam === undefined || seznam.length === 0) return null;
  const hlaska = seznam[0];
  return typeof hlaska === "string" ? hlaska : null;
}

function mapaChybyRegistrace(
  status: number,
  telo: unknown,
): AuthVysledek<PoleRegistrace> {
  if (jeApiChyba(telo)) {
    const chyba: ApiErrorBody = telo.error;
    if (chyba.code === "VALIDATION_ERROR") {
      const detaily = chyba.details ?? {};
      const chybyPoli: Partial<Record<PoleRegistrace, string>> = {};
      const pole: readonly PoleRegistrace[] = [
        "jmeno",
        "prijmeni",
        "email",
        "heslo",
        "telefon",
        "discordNick",
        "skola",
        "trida",
        "kod",
      ];
      for (const klic of pole) {
        const hlaska = prvniHlaska(detaily, klic);
        if (hlaska !== null) chybyPoli[klic] = hlaska;
      }
      return { uspech: false, chyba: chyba.message, chybyPoli };
    }
    if (chyba.code === "KOD_NEPLATNY" || chyba.code === "KOD_EXPIROVANY") {
      return {
        uspech: false,
        chyba: chyba.message,
        chybyPoli: { kod: chyba.message },
      };
    }
    if (chyba.code === "EMAIL_OBSAZEN") {
      return {
        uspech: false,
        chyba: chyba.message,
        chybyPoli: { email: chyba.message },
      };
    }
    return { uspech: false, chyba: chyba.message, chybyPoli: {} };
  }
  void status;
  return { uspech: false, chyba: OBECNA_CHYBA, chybyPoli: {} };
}

/** Chyba serveru rozdělená na hlášku formuláře a hlášky u polí. */
function chybaFormulare<TPole extends string>(telo: unknown, pole: readonly TPole[]): AuthVysledek<TPole> {
  if (!jeApiChyba(telo)) return { uspech: false, chyba: OBECNA_CHYBA, chybyPoli: {} };
  const chybyPoli: Partial<Record<TPole, string>> = {};
  for (const klic of pole) {
    const hlaska = prvniHlaska(telo.error.details ?? {}, klic);
    if (hlaska !== null) chybyPoli[klic] = hlaska;
  }
  return { uspech: false, chyba: telo.error.message, chybyPoli };
}

function mapaChybyPrihlaseni(
  status: number,
  telo: unknown,
): AuthVysledek<PolePrihlaseni> {
  if (jeApiChyba(telo)) {
    const chyba: ApiErrorBody = telo.error;
    if (chyba.code === "VALIDATION_ERROR") {
      const detaily = chyba.details ?? {};
      const chybyPoli: Partial<Record<PolePrihlaseni, string>> = {};
      const pole: readonly PolePrihlaseni[] = ["email", "heslo"];
      for (const klic of pole) {
        const hlaska = prvniHlaska(detaily, klic);
        if (hlaska !== null) chybyPoli[klic] = hlaska;
      }
      return { uspech: false, chyba: chyba.message, chybyPoli };
    }
    return { uspech: false, chyba: chyba.message, chybyPoli: {} };
  }
  void status;
  return { uspech: false, chyba: OBECNA_CHYBA, chybyPoli: {} };
}

/**
 * Lokální generování kódu pro offline/demo režim (původní chování).
 * S backendem se nevolá — tam kódy tvoří `POST /api/admin/codes`.
 */
function vytvorLokalniKod(
  poznamkaCista: string,
  role: RoleKodu,
  authRole: AuthRole | null,
  maAdmina: boolean,
): DemoKod {
  if (maAdmina && !jeAuthAdmin(authRole)) {
    throw new Error("Generovat kódy může jen admin.");
  }
  if (!smiNastavitRoliKodu(role, authRole === "SUPERADMIN")) {
    throw new Error("Kód s vyšší rolí než člen smí vytvořit jen hlavní admin.");
  }
  const vsechny = purgeExpirovanychKodu();
  const ted = Date.now();
  const novy: DemoKod = {
    id: noveId(),
    kod: nahodnyKod(new Set(vsechny.map((k) => k.kod))),
    createdAt: new Date(ted).toISOString(),
    expiresAt: new Date(ted + DESET_MINUT_MS).toISOString(),
    poznamka: poznamkaCista.length === 0 ? null : poznamkaCista,
    role,
  };
  const next = [novy, ...vsechny];
  bezpecnePis(CODES_KEY, JSON.stringify(next));
  // Read-back verifikace: soukromý režim tiše spolkne zápis —
  // bez ní bychom ukázali fantomový kód, který nikde není.
  const overeno = ctiKodyRaw().some((k) => k.id === novy.id);
  if (!overeno) {
    throw new Error(
      "Kód se nepodařilo uložit (prohlížeč odmítl zápis, např. soukromý režim). Povol úložiště a zkus to znovu.",
    );
  }
  return novy;
}

interface AuthKontext {
  user: ApiUser | null;
  isLoading: boolean;
  prihlasen: boolean;
  isAdmin: boolean;
  /** Hlavní admin. Vždy implikuje `isAdmin`. */
  isSuperadmin: boolean;
  /**
   * Správa výprav a schůzek: úroveň `akceVypravy` z nastavení oprávnění
   * (výchozí aktivní člen a výš; admin vždy). Server hlídá totéž.
   */
  muzeSpravovatVypravy: boolean;
  /** Stránka Nastavení: rada, vedení a admini. */
  smiNastaveni: boolean;
  /** Co přihlášený smí a vidí podle nastavení hlavního admina. */
  opravneni: MojeOpravneni;
  /** Celé nastavení oprávnění (výchozí, dokud server neodpoví). */
  nastaveniOpravneni: OpravneniNastaveni;
  /** Po uložení v Nastavení: převezme nové hodnoty bez dalšího dotazu. */
  nastavOpravneni: (nastaveni: OpravneniNastaveni) => void;
  /** Server zatím neodpověděl: `user` je kopie z telefonu, nebo není známý. */
  bezOvereni: boolean;
  /** Zkusí session ověřit hned (tlačítko „Zkusit znovu“). */
  overZnovu: () => Promise<void>;
  /** True, dokud v systému není žádný ADMIN — probíhá prvotní nastavení. */
  jeBootstrap: boolean;
  kody: DemoKod[];
  register: (vstup: RegistraceVstup) => Promise<AuthVysledek<PoleRegistrace>>;
  login: (vstup: PrihlaseniVstup) => Promise<AuthVysledek<PolePrihlaseni>>;
  overKod: (kod: string) => Promise<VysledekOvereniKodu>;
  /** Nové heslo s jednorázovým kódem. Úspěch rovnou přihlásí. */
  obnovHeslo: (vstup: { email: string; kod: string; heslo: string }) => Promise<AuthVysledek<PoleObnovy>>;
  /** Smaže vlastní účet. Úspěch smaže i data v tomhle zařízení. */
  smazVlastniUcet: (heslo: string) => Promise<AuthVysledek<"heslo">>;
  odhlasit: () => void;
  /**
   * Obdoba POST /api/admin/codes — expirace fixně +10 minut.
   * S backendem jde na server a bez spojení se odmítne.
   * Zamítnutí (ne-admin) vyhazuje česky (konzumuje CodesPanel).
   */
  generujKod: (poznamka: string, role: RoleKodu) => Promise<DemoKod>;
}

const AuthContext = createContext<AuthKontext | null>(null);

function maSystemAdmina(uzivatele: DemoUserRecord[]): boolean {
  return uzivatele.some((u) => jeAuthAdmin(u.authRole));
}

/** Sdílený provider — jediný zdroj session pro celou aplikaci. */
export function AuthProvider({ children }: { children: ReactNode }): JSX.Element {
  const [user, setUser] = useState<ApiUser | null>(null);
  /** Obdoba GET /me — při mountu načte session, do té doby skeleton. */
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [kody, setKody] = useState<DemoKod[]>([]);
  const [jeBootstrap, setJeBootstrap] = useState<boolean>(false);

  const [bezOvereni, setBezOvereni] = useState<boolean>(false);
  const [nastaveniOpravneni, setNastaveniOpravneni] =
    useState<OpravneniNastaveni>(VYCHOZI_OPRAVNENI);
  /** Přihlášení a odhlášení zneplatní ověření, které zrovna běží. */
  const generaceRef = useRef<number>(0);
  const probihaRef = useRef<Promise<void> | null>(null);
  const posledniPokusRef = useRef<number>(0);

  /** Ověřený účet: cizí data pryč, kopie do telefonu, pak teprve na obrazovku. */
  const prijmiUcet = useCallback((uzivatel: ApiUser): void => {
    prevezmiData(uzivatel.id);
    ulozUcet(uzivatel);
    setUser((predchozi) =>
      predchozi !== null && JSON.stringify(predchozi) === JSON.stringify(uzivatel)
        ? predchozi
        : uzivatel,
    );
    setBezOvereni(false);
  }, []);

  const zahodUcet = useCallback((iZpevnik: boolean): void => {
    smazUcet();
    smazSoukromaData({ iZpevnik });
    setUser(null);
    setKody([]);
    setBezOvereni(false);
  }, []);

  /** Server neodpověděl: zůstane zobrazený účet, jinak naposledy ověřený. */
  const pouzijUlozenyUcet = useCallback((): void => {
    const ulozeny = nactiUcet();
    setUser((predchozi) => predchozi ?? (ulozeny === null ? null : doplnTrio(ulozeny)));
    setBezOvereni(true);
  }, []);

  const overZnovu = useCallback((): Promise<void> => {
    if (probihaRef.current !== null) return probihaRef.current;
    const beh = (async (): Promise<void> => {
      posledniPokusRef.current = Date.now();
      const generace = generaceRef.current;
      if (cekaOdhlaseni() && !(await dokonciOdhlaseni())) {
        // Odhlášený na tomhle telefonu je, jen o tom server ještě neví.
        return;
      }
      const stav = vyhodnotSession(await volejSLimitem(ME_PATH, "GET"), ctiUsera);
      if (generace !== generaceRef.current) return;
      if (stav.druh === "prihlasen") prijmiUcet(stav.user);
      else if (stav.druh === "odhlasen") zahodUcet(false);
      else {
        oznamSpojeni(false);
        pouzijUlozenyUcet();
      }
    })().finally(() => {
      probihaRef.current = null;
    });
    probihaRef.current = beh;
    return beh;
  }, [prijmiUcet, zahodUcet, pouzijUlozenyUcet]);

  /* Start: s backendem ověření session, bez něj lokální demo účty. */
  useEffect(() => {
    let zive = true;
    if (apiBase().length === 0) {
      const nactiDemo = (): void => {
        const uzivatele = parseUzivatele();
        const sid = bezpecneCti(SESSION_KEY);
        const zaznam = sid === null ? undefined : uzivatele.find((u) => u.id === sid);
        setUser(zaznam === undefined ? null : verejnyProfil(zaznam));
        setJeBootstrap(!maSystemAdmina(uzivatele));
        setKody(purgeExpirovanychKodu());
      };
      nactiDemo();
      setIsLoading(false);
      window.addEventListener("storage", nactiDemo);
      return () => {
        window.removeEventListener("storage", nactiDemo);
      };
    }

    // Bootstrap vlastní server (první kód i první admin bez session);
    // klientský banner proto neukazujeme — jeBootstrap drží server.
    setKody(purgeExpirovanychKodu());
    const start = (): void => {
      if (zive) setIsLoading(false);
    };
    // Slabý signál nesmí držet přihlášeného u kostry: po chvíli se ukáže
    // uložený účet a ověření doběhne na pozadí.
    const netrpelive = (): void => {
      if (!zive || nactiUcet() === null) return;
      oznamSpojeni(false);
      pouzijUlozenyUcet();
      start();
    };
    const casovac = window.setTimeout(
      netrpelive,
      navigator.onLine === false ? 0 : CEKANI_NA_OVERENI_MS,
    );
    void overZnovu().then(() => {
      window.clearTimeout(casovac);
      start();
    });
    return () => {
      zive = false;
      window.clearTimeout(casovac);
    };
  }, [overZnovu, pouzijUlozenyUcet]);

  /* Návrat spojení: session se ověří sama, při 401 se uživatel odhlásí. */
  useEffect(() => {
    if (apiBase().length === 0) return;
    const jeCoOverit = (): boolean => bezOvereni || !maSpojeni() || cekaOdhlaseni();
    const zkus = (): void => {
      if (document.hidden || !jeCoOverit()) return;
      void overZnovu();
    };
    const online = (): void => {
      void overZnovu();
    };
    const offline = (): void => oznamSpojeni(false);
    // Jiné volání prošlo. Odstup brání smyčce, když padá jen `GET /api/me`.
    const zmenaSpojeni = (): void => {
      if (!maSpojeni() || !bezOvereni) return;
      if (Date.now() - posledniPokusRef.current < OPAKOVANI_OVERENI_MS / 4) return;
      void overZnovu();
    };
    const casovac = window.setInterval(zkus, OPAKOVANI_OVERENI_MS);
    const zrusSledovani = sledujSpojeni(zmenaSpojeni);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", zkus);
    return () => {
      window.clearInterval(casovac);
      zrusSledovani();
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", zkus);
    };
  }, [bezOvereni, overZnovu]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setKody(purgeExpirovanychKodu());
    }, 15000);
    // Druhé okno téže aplikace: odhlášení platí hned, jiný účet se ověří.
    const sync = (udalost: StorageEvent): void => {
      if (apiBase().length === 0) return;
      setKody(purgeExpirovanychKodu());
      if (udalost.key !== KLIC_UCTU && udalost.key !== null) return;
      if (udalost.newValue === null) {
        generaceRef.current += 1;
        setUser(null);
        setBezOvereni(false);
      } else if (!zmenilSeUcet(udalost.oldValue, udalost.newValue)) {
        return;
      }
      void overZnovu();
    };
    window.addEventListener("storage", sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", sync);
    };
  }, [overZnovu]);

  const register = useCallback(
    async (vstup: RegistraceVstup): Promise<AuthVysledek<PoleRegistrace>> => {
      const chybyPoli: Partial<Record<PoleRegistrace, string>> = {};
      const chybaJmena = validujJmeno(vstup.jmeno);
      const chybaPrijmeni = validujPrijmeni(vstup.prijmeni);
      const chybaEmailu = validujEmail(vstup.email);
      const chybaHesla = validujHeslo(vstup.heslo);
      const chybaTelefonu = validujTelefon(vstup.telefon);
      const chybaDiscordu = validujDiscordNick(vstup.discordNick);
      const chybaSkoly = validujSkolu(vstup.skola);
      const chybaTridy = validujTridu(vstup.trida);
      const chybaTvaru = validujTvarKodu(vstup.kod);
      if (chybaJmena !== null) chybyPoli.jmeno = chybaJmena;
      if (chybaPrijmeni !== null) chybyPoli.prijmeni = chybaPrijmeni;
      if (chybaEmailu !== null) chybyPoli.email = chybaEmailu;
      if (chybaHesla !== null) chybyPoli.heslo = chybaHesla;
      if (chybaTelefonu !== null) chybyPoli.telefon = chybaTelefonu;
      if (chybaDiscordu !== null) chybyPoli.discordNick = chybaDiscordu;
      if (chybaSkoly !== null) chybyPoli.skola = chybaSkoly;
      if (chybaTridy !== null) chybyPoli.trida = chybaTridy;
      if (chybaTvaru !== null) chybyPoli.kod = chybaTvaru;
      if (Object.keys(chybyPoli).length > 0) {
        return {
          uspech: false,
          chyba: "Zkontroluj zvýrazněná pole.",
          chybyPoli,
        };
      }

      // Server je zdrojem pravdy (i chybové odpovědi). Lokální demo níže
      // jede jen bez nastaveného backendu, výpadek registraci odmítne.
      const payload: Record<string, unknown> = {
        jmeno: vstup.jmeno.trim(),
        email: vstup.email.trim().toLowerCase(),
        heslo: vstup.heslo,
        kod: normalizujKod(vstup.kod),
      };
      const prijmeni = normalizujNepovinny(vstup.prijmeni);
      const telefon = normalizujNepovinny(vstup.telefon);
      const discordNick = normalizujNepovinny(vstup.discordNick);
      // Škola/třída: server normalizuje prázdné na "" — posíláme vždy
      // ořezané (prázdné → ""), stejně jako serverová CistaRegistrace.
      const skola: string = (vstup.skola ?? "").trim();
      const trida: string = (vstup.trida ?? "").trim();
      if (prijmeni !== null) payload["prijmeni"] = prijmeni;
      if (telefon !== null) payload["telefon"] = telefon;
      if (discordNick !== null) payload["discordNick"] = discordNick;
      payload["skola"] = skola;
      payload["trida"] = trida;
      if (cekaOdhlaseni()) await dokonciOdhlaseni();
      const backend = await volejBackend(REGISTER_PATH, "POST", payload);
      if (backend.druh === "sit") {
        return { uspech: false, chyba: BEZ_SPOJENI_REGISTRACE, chybyPoli: {} };
      }
      if (backend.druh === "odpoved") {
        const uzivatel = ctiUsera(backend.telo);
        if (
          (backend.status === 201 || backend.status === 200) &&
          uzivatel !== null
        ) {
          generaceRef.current += 1;
          nastavCekaOdhlaseni(false);
          nastavTrvalost(true);
          prijmiUcet(uzivatel);
          setJeBootstrap(false);
          return { uspech: true, chyba: null, chybyPoli: {} };
        }
        return mapaChybyRegistrace(backend.status, backend.telo);
      }

      const email = vstup.email.trim().toLowerCase();
      const kodCisty = normalizujKod(vstup.kod);
      const uzivatele = parseUzivatele();
      if (uzivatele.some((u) => u.email.toLowerCase() === email)) {
        return {
          uspech: false,
          chyba: "Tento e-mail je už obsazený. Zkus se přihlásit.",
          chybyPoli: { email: "Tento e-mail je už obsazený." },
        };
      }

      const vsechnyKody = ctiKodyRaw();
      const kod = vsechnyKody.find((k) => k.kod === kodCisty);
      if (kod === undefined) {
        return {
          uspech: false,
          chyba: "Kód je neplatný. Zkontroluj ho, nebo požádej vedoucí o nový.",
          chybyPoli: { kod: "Kód je neplatný." },
        };
      }
      // KOD_EXPIROVANY (410) — česky, vhodné k přímému zobrazení.
      // Stejně jako server: expirovaný kód z úložiště hned zmizí.
      if (Date.parse(kod.expiresAt) <= Date.now()) {
        setKody(purgeExpirovanychKodu());
        return {
          uspech: false,
          chyba: "Kód vypršel (platí 10 minut). Požádej vedoucí o nový.",
          chybyPoli: { kod: "Kód vypršel." },
        };
      }

      // Bootstrap: pokud ještě neexistuje žádný ADMIN, první registrovaný
      // uživatel se stane adminem (role admin / authRole ADMIN).
      const jePrvniAdmin = !maSystemAdmina(uzivatele);
      const profilKodu = mapujRoliNaProfil(kod.role);
      const ted = new Date().toISOString();
      const novy: DemoUserRecord = {
        id: noveId(),
        jmeno: vstup.jmeno.trim(),
        prijmeni: normalizujNepovinny(vstup.prijmeni) ?? undefined,
        email,
        telefon: normalizujNepovinny(vstup.telefon),
        discordNick: normalizujNepovinny(vstup.discordNick),
        skola: (vstup.skola ?? "").trim(),
        trida: (vstup.trida ?? "").trim(),
        heslo: await hashDemoHesla(vstup.heslo),
        role: jePrvniAdmin ? "admin" : kod.role,
        authRole: jePrvniAdmin ? "SUPERADMIN" : "USER",
        clenstvi: jePrvniAdmin ? "aktivni_clen" : profilKodu.clenstvi,
        funkce: jePrvniAdmin ? null : profilKodu.funkce,
        isAdmin: jePrvniAdmin,
        isSuperadmin: jePrvniAdmin,
        createdAt: ted,
        updatedAt: ted,
      };
      // Kód je opakovaně použitelný — mizí jen expirací (purge).
      const zbyvajici = vsechnyKody.filter((k) =>
        jePlatnyKod(k, Date.now()),
      );
      bezpecnePis(CODES_KEY, JSON.stringify(zbyvajici));
      bezpecnePis(USERS_KEY, JSON.stringify([...uzivatele, novy]));
      bezpecnePis(SESSION_KEY, novy.id);
      setKody(zbyvajici);
      setUser(verejnyProfil(novy));
      if (jePrvniAdmin) {
        setJeBootstrap(false);
      }
      return { uspech: true, chyba: null, chybyPoli: {} };
    },
    [prijmiUcet],
  );

  const overKod = useCallback(
    async (kod: string): Promise<VysledekOvereniKodu> => {
      const cisty = normalizujKod(kod);
      if (cisty.length !== VALIDACE.kodDelka) {
        return { ok: false, chyba: VALIDACNI_ZPRAVY.kodNeplatnyTvar };
      }
      const odpoved = await volejBackend(OVERENI_KODU_PATH, "POST", { kod: cisty });
      if (odpoved.druh === "sit") return { ok: false, chyba: BEZ_SPOJENI_KOD };
      if (odpoved.druh === "odpoved") {
        if (odpoved.status === 200 && jeOvereniKodu(odpoved.telo)) {
          return { ok: true, expiresAt: odpoved.telo.expiresAt, role: roleKoduNeboClen(odpoved.telo.role) };
        }
        return { ok: false, chyba: hlaskaOvereni(odpoved.telo) };
      }
      const nalezeny = ctiKodyRaw().find((radek) => radek.kod === cisty);
      if (nalezeny === undefined || !jePlatnyKod(nalezeny, Date.now())) {
        return { ok: false, chyba: VALIDACNI_ZPRAVY.kodNeznamy };
      }
      return { ok: true, expiresAt: nalezeny.expiresAt, role: nalezeny.role };
    },
    [],
  );

  const login = useCallback(
    async (vstup: PrihlaseniVstup): Promise<AuthVysledek<PolePrihlaseni>> => {
      const chybyPoli: Partial<Record<PolePrihlaseni, string>> = {};
      const chybaEmailu = validujEmail(vstup.email);
      const chybaHesla =
        vstup.heslo.length === 0 ? VALIDACNI_ZPRAVY.hesloPovinne : null;
      if (chybaEmailu !== null) chybyPoli.email = chybaEmailu;
      if (chybaHesla !== null) chybyPoli.heslo = chybaHesla;
      if (Object.keys(chybyPoli).length > 0) {
        return {
          uspech: false,
          chyba: "Zkontroluj zvýrazněná pole.",
          chybyPoli,
        };
      }

      // Backend-first: server je zdrojem pravdy. Pozor: demo-účty
      // z offline režimu v DB nejsou → 401 znamená přeregistrovat se.
      if (cekaOdhlaseni()) await dokonciOdhlaseni();
      const odpoved = await volejBackend(LOGIN_PATH, "POST", {
        email: vstup.email.trim().toLowerCase(),
        heslo: vstup.heslo,
        zustat: vstup.zustat === true,
      });
      if (odpoved.druh === "sit") {
        return { uspech: false, chyba: BEZ_SPOJENI_PRIHLASENI, chybyPoli: {} };
      }
      if (odpoved.druh === "odpoved") {
        const uzivatel = ctiUsera(odpoved.telo);
        if (odpoved.status === 200 && uzivatel !== null) {
          generaceRef.current += 1;
          nastavCekaOdhlaseni(false);
          nastavTrvalost(vstup.zustat === true);
          prijmiUcet(uzivatel);
          setJeBootstrap(false);
          return { uspech: true, chyba: null, chybyPoli: {} };
        }
        return mapaChybyPrihlaseni(odpoved.status, odpoved.telo);
      }

      const email = vstup.email.trim().toLowerCase();
      const zaznam = parseUzivatele().find(
        (u) => u.email.toLowerCase() === email,
      );
      const hash = await hashDemoHesla(vstup.heslo);
      const sedi =
        zaznam !== undefined && (zaznam.heslo === hash || zaznam.heslo === vstup.heslo);
      if (zaznam === undefined || !sedi) {
        return {
          uspech: false,
          chyba: "Špatný e-mail nebo heslo.",
          chybyPoli: {},
        };
      }
      if (zaznam.heslo !== hash) {
        const dalsi = parseUzivatele().map((ucet) =>
          ucet.id === zaznam.id ? { ...ucet, heslo: hash } : ucet,
        );
        bezpecnePis(USERS_KEY, JSON.stringify(dalsi));
      }
      bezpecnePis(SESSION_KEY, zaznam.id);
      setUser(verejnyProfil(zaznam));
      return { uspech: true, chyba: null, chybyPoli: {} };
    },
    [prijmiUcet],
  );

  const obnovHeslo = useCallback(
    async (vstup: { email: string; kod: string; heslo: string }): Promise<AuthVysledek<PoleObnovy>> => {
      const chybyPoli: Partial<Record<PoleObnovy, string>> = {};
      // Společná hláška mluví o pozvánkovém kódu, tenhle je na heslo.
      const chybaKodu = vstup.kod.trim().length === 0 ? "Zadej kód." : validujTvarKodu(vstup.kod);
      const chybaEmailu = validujEmail(vstup.email);
      const chybaHesla = validujHeslo(vstup.heslo);
      if (chybaKodu !== null) chybyPoli.kod = chybaKodu;
      if (chybaEmailu !== null) chybyPoli.email = chybaEmailu;
      if (chybaHesla !== null) chybyPoli.heslo = chybaHesla;
      if (Object.keys(chybyPoli).length > 0) {
        return { uspech: false, chyba: "Zkontroluj zvýrazněná pole.", chybyPoli };
      }
      if (cekaOdhlaseni()) await dokonciOdhlaseni();
      const odpoved = await volejBackend(OBNOVA_HESLA_PATH, "POST", {
        email: vstup.email.trim().toLowerCase(),
        kod: normalizujKod(vstup.kod),
        heslo: vstup.heslo,
      });
      if (odpoved.druh !== "odpoved") {
        return { uspech: false, chyba: odpoved.druh === "sit" ? BEZ_SPOJENI : JEN_SE_SERVEREM, chybyPoli: {} };
      }
      const uzivatel = ctiUsera(odpoved.telo);
      if (odpoved.status !== 200 || uzivatel === null) {
        return chybaFormulare(odpoved.telo, ["email", "kod", "heslo"]);
      }
      generaceRef.current += 1;
      nastavCekaOdhlaseni(false);
      nastavTrvalost(true);
      prijmiUcet(uzivatel);
      return { uspech: true, chyba: null, chybyPoli: {} };
    },
    [prijmiUcet],
  );

  const smazVlastniUcet = useCallback(
    async (heslo: string): Promise<AuthVysledek<"heslo">> => {
      const odpoved = await volejBackend(ME_PATH, "DELETE", { heslo });
      if (odpoved.druh !== "odpoved") {
        return { uspech: false, chyba: odpoved.druh === "sit" ? BEZ_SPOJENI : JEN_SE_SERVEREM, chybyPoli: {} };
      }
      if (odpoved.status !== 200) return chybaFormulare(odpoved.telo, ["heslo"]);
      // Cookie smazal server, čekat na odhlášení není na co.
      generaceRef.current += 1;
      zahodUcet(true);
      return { uspech: true, chyba: null, chybyPoli: {} };
    },
    [zahodUcet],
  );

  const odhlasit = useCallback((): void => {
    generaceRef.current += 1;
    if (apiBase().length > 0) {
      // Cookie je httpOnly, smazat ji umí jen server. Bez spojení se odhlášení
      // zapíše a dokončí po připojení, do té doby se účet neobnoví.
      nastavCekaOdhlaseni(true);
      void dokonciOdhlaseni();
    }
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      // Bez storage prostě zahodíme stav v paměti.
    }
    zahodUcet(true);
  }, [zahodUcet]);

  /** Obdoba POST /api/admin/codes — expirace fixně +10 minut. */
  const generujKod = useCallback(
    async (poznamka: string, role: RoleKodu): Promise<DemoKod> => {
      const cista =
        poznamka.trim().length === 0
          ? null
          : poznamka.trim().slice(0, VALIDACE.poznamkaMaxDelka);
      // Backend-first: the server checks the admin role.
      // Without an API the local demo can still mint a code.
      // The real server never mints a code until an admin exists.
      const odpoved = await volejBackend(
        ADMIN_CODES_PATH,
        "POST",
        cista === null ? { role } : { poznamka: cista, role },
      );
      if (odpoved.druh === "sit") throw new Error(BEZ_SPOJENI_NOVY_KOD);
      if (odpoved.druh === "odpoved") {
        if (odpoved.status === 201) {
          const kod = ctiKod(odpoved.telo, cista);
          if (kod === null) {
            throw new Error(
              "Server vrátil neočekávanou odpověď. Zkus to znovu.",
            );
          }
          // Kód je opakovaně použitelný — cache slouží jen k výpisu,
          // zdrojem pravdy je DB (list endpoint kontrakt nemá).
          const next = [kod, ...purgeExpirovanychKodu()];
          bezpecnePis(CODES_KEY, JSON.stringify(next));
          setKody(next);
          return kod;
        }
        // 403 má dva důvody (ne-admin, vyšší role), rozliší je hláška serveru.
        if (jeApiChyba(odpoved.telo)) {
          throw new Error(odpoved.telo.error.message);
        }
        throw new Error("Kód se nepodařilo vygenerovat. Zkus to znovu.");
      }
      // Demo bez backendu: původní lokální generování.
      // Bootstrap: dokud neexistuje žádný admin, jde vygenerovat první kód
      // bez přihlášení; po vytvoření prvního admina už jen ADMIN.
      const novy = vytvorLokalniKod(
        cista ?? "",
        role,
        user?.authRole ?? null,
        maSystemAdmina(parseUzivatele()),
      );
      setKody((prev) => [novy, ...prev]);
      return novy;
    },
    [user],
  );

  // Oprávnění se čtou po každém přihlášení; bez serveru zůstanou výchozí.
  const userIdProOpravneni = user?.id ?? null;
  useEffect(() => {
    if (userIdProOpravneni === null) {
      setNastaveniOpravneni(VYCHOZI_OPRAVNENI);
      return;
    }
    let zruseno = false;
    void nactiOpravneni().then((vysledek) => {
      if (!zruseno && vysledek.ok) setNastaveniOpravneni(vysledek.data.nastaveni);
    });
    return () => {
      zruseno = true;
    };
  }, [userIdProOpravneni]);

  const nastavOpravneni = useCallback((nastaveni: OpravneniNastaveni): void => {
    setNastaveniOpravneni(nastaveni);
  }, []);

  const hodnota = useMemo<AuthKontext>(() => {
    // Superadmin passes every admin gate even if `isAdmin` is missing or false.
    const superadminPriznak: boolean =
      user !== null &&
      (user.isSuperadmin === true || user.authRole === "SUPERADMIN");
    const adminPriznak: boolean =
      superadminPriznak ||
      (user?.isAdmin ??
        (user !== null && jeAuthAdmin(user.authRole) ? true : false));
    // Profil s fallbackem ze starého `role` (trio je v kontraktu optional).
    const profil: ClenskyProfil | null =
      user === null
        ? null
        : {
            clenstvi:
              user.clenstvi ?? mapujRoliNaProfil(user.role).clenstvi,
            funkce: user.funkce ?? mapujRoliNaProfil(user.role).funkce,
            isAdmin: adminPriznak,
          };
    const uroven = profil === null ? null : urovenProfilu({ ...profil, isSuperadmin: superadminPriznak });
    const opravneni: MojeOpravneni =
      uroven === null
        ? (Object.fromEntries(KLICE_OPRAVNENI.map((k) => [k, false])) as MojeOpravneni)
        : opravneniProUroven(nastaveniOpravneni, uroven);
    return {
      user,
      isLoading,
      prihlasen: user !== null,
      isAdmin: adminPriznak,
      isSuperadmin: superadminPriznak,
      muzeSpravovatVypravy: opravneni.akceVypravy,
      smiNastaveni: uroven !== null && splnujeUroven(uroven, "rada"),
      opravneni,
      nastaveniOpravneni,
      nastavOpravneni,
      bezOvereni,
      overZnovu,
      jeBootstrap,
      kody,
      register,
      login,
      overKod,
      obnovHeslo,
      smazVlastniUcet,
      odhlasit,
      generujKod,
    };
  }, [user, isLoading, bezOvereni, overZnovu, jeBootstrap, kody, register, login, overKod, obnovHeslo, smazVlastniUcet, odhlasit, generujKod, nastaveniOpravneni, nastavOpravneni]);

  return createElement(AuthContext.Provider, { value: hodnota }, children);
}

/** Čte sdílenou session z AuthProvidera. Musí být uvnitř providera. */
export function useAuth(): AuthKontext {
  const ctx = useContext(AuthContext);
  if (ctx === null) {
    throw new Error("useAuth musí být uvnitř <AuthProvider>.");
  }
  return ctx;
}

export type UseAuth = AuthKontext;
