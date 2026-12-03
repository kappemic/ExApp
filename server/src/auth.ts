/**
 * server/src/auth.ts — hash hesel, JWT session a auth middleware.
 *
 * - Hesla se hashují POUZE na serveru (bcryptjs, cost 10 — čistě JS
 *   implementace, vyšší cost by zbytečně brzdil UX).
 * - Session je JWT v httpOnly cookie `exapp_session` (primárně),
 *   fallback `Authorization: Bearer` pro nativní klienty.
 * - `ApiUser` nikdy nenese hash — mapuje ho `toApiUser`.
 * - Admin se pozná POUZE podle čerstvého `is_admin` z DB (sloupec
 *   `users.is_admin`, migrace 0005). SUPERADMIN je `is_superadmin`
 *   (migrace 0019) a vždy implikuje admina. Staré `role === 'admin'`
 *   se pro guardy nečte — `role` je jen dual-write mirror (trioNaRoli).
 * - `vyzadujSpravceVyprav` je dual-guard pro mutující expedice-routy:
 *   projde, když úroveň uživatele splní nastavení `akceVypravy` (opravneni.ts).
 */

import bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { sql } from "drizzle-orm";
import { isKnownRole } from "../../src/config/roles";
import type {
  ClenskyProfil,
  Clenstvi,
  Funkce,
  Role,
} from "../../src/config/roles";
import type { ApiUser, AuthRole, UserId } from "../../src/shared/api-types";
import { posliChybu } from "./chyby";
import { getDb } from "./db";
import { users } from "../../drizzle/schema/users";
import { jeProdukce, ctiEnv } from "./prostredi";
import { maOpravneni } from "./opravneni";


export const COOKIE_NAME = "exapp_session";
const BCRYPT_COST = 10;
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface TokenPayload {
  sub: string;
}

export interface SessionUzivatel {
  id: string;
  email: string;
  role: Role;
  authRole: AuthRole;
  /** 3D trio čtené čerstvě z DB (guards ho nečtou z tokenu). */
  clenstvi: Clenstvi;
  funkce: Funkce;
  isAdmin: boolean;
  /** Čerstvé `users.is_superadmin`. Token ho nenosí. */
  isSuperadmin: boolean;
}

export interface AutentizovanyRequest extends Request {
  uzivatel: SessionUzivatel;
}

type DbUserRow = typeof users.$inferSelect;

/** Placeholder shipped in `.env.example`. It is long enough, and public. */
const JWT_TAJEMSTVI_Z_EXAMPLE = "zamen-za-minimalne-32-znaku-nahodny-retezec";

/** True when the value can sign sessions. The example string cannot. */
export function jePouzitelneJwtTajnemstvi(secret: string | undefined): boolean {
  return (
    secret !== undefined &&
    secret.length >= 32 &&
    secret !== JWT_TAJEMSTVI_Z_EXAMPLE
  );
}

function jwtSecret(): string {
  const secret = ctiEnv("AUTH_JWT_SECRET");
  if (!jePouzitelneJwtTajnemstvi(secret)) {
    throw new Error(
      "AUTH_JWT_SECRET musí být vlastní náhodný řetězec, aspoň 32 znaků. Ukázka z .env.example se nesmí použít.",
    );
  }
  return secret as string;
}

/** Bcrypt hash hesla — server-only, nikdy se neposílá klientovi. */
export async function hashHesla(heslo: string): Promise<string> {
  return bcrypt.hash(heslo, BCRYPT_COST);
}

/** Porovná plaintext heslo s hashem. Prázdný hash = legacy řádek → false. */
export async function overHeslo(heslo: string, hash: string): Promise<boolean> {
  if (hash.length === 0) return false;
  try {
    return await bcrypt.compare(heslo, hash);
  } catch {
    return false;
  }
}

/** Fixed cost-10 hash so a missing account still spends a bcrypt compare. */
const ATRAPA_HESLA =
  "$2b$10$l7mIz.hmT.ZHD3cf0amD.eGaIzKkbzbrSi23YjkqD62MD4.7xlM0i";

/**
 * Same work for a real hash and for a missing account.
 * A missing or empty hash always returns false, after one compare.
 */
export async function overHesloNeboAtrapa(
  heslo: string,
  hash: string | null | undefined,
): Promise<boolean> {
  const maHash = hash !== undefined && hash !== null && hash.length > 0;
  const shoda = await overHeslo(heslo, maHash ? hash : ATRAPA_HESLA);
  return maHash && shoda;
}

/** Podepíše krátký JWT (jen sub). Roli si middleware vždy čte čerstvě z DB. */
export function podepisToken(userId: string): string {
  return jwt.sign({ sub: userId } satisfies TokenPayload, jwtSecret(), {
    algorithm: "HS256",
    expiresIn: "7d",
  });
}

function overToken(token: string): string | null {
  try {
    const payload = jwt.verify(token, jwtSecret(), {
      algorithms: ["HS256"],
    }) as Partial<TokenPayload>;
    if (typeof payload.sub !== "string" || payload.sub.length === 0) return null;
    return payload.sub;
  } catch {
    return null;
  }
}

function ctiTokenZRequestu(req: Request): string | null {
  const cookies = req.cookies as unknown;
  if (typeof cookies === "object" && cookies !== null) {
    const kandidat = (cookies as Record<string, unknown>)[COOKIE_NAME];
    if (typeof kandidat === "string" && kandidat.length > 0) return kandidat;
  }
  const hlavicka = req.headers.authorization;
  if (typeof hlavicka === "string" && hlavicka.startsWith("Bearer ")) {
    const token = hlavicka.slice("Bearer ".length).trim();
    return token.length > 0 ? token : null;
  }
  return null;
}

/**
 * True when the request authenticates only by Bearer token. The session cookie
 * wins in `ctiTokenZRequestu`, so a request carrying it stays CSRF-relevant.
 */
export function jeBearerBezSessionCookie(req: Request): boolean {
  const cookies = req.cookies as unknown;
  if (typeof cookies === "object" && cookies !== null) {
    const kandidat = (cookies as Record<string, unknown>)[COOKIE_NAME];
    if (typeof kandidat === "string" && kandidat.length > 0) return false;
  }
  const hlavicka = req.headers.authorization;
  return typeof hlavicka === "string" && hlavicka.startsWith("Bearer ");
}

/**
 * SUPERADMIN beats ADMIN. A superadmin row is also an admin
 * (`is_superadmin` implies `is_admin`).
 */
export function authRoleZRadku(isAdmin: boolean, isSuperadmin: boolean): AuthRole {
  if (isSuperadmin) return "SUPERADMIN";
  if (isAdmin) return "ADMIN";
  return "USER";
}

/**
 * Setting isSuperadmin forces isAdmin. Clearing isAdmin clears isSuperadmin
 * so the DB CHECK (`is_superadmin` implies `is_admin`) holds in one UPDATE.
 * An explicit isSuperadmin=true wins over isAdmin=false in the same body.
 */
export function slucAdminASuperadmin(
  stavajici: { isAdmin: boolean; isSuperadmin: boolean },
  vstup: { isAdmin?: boolean; isSuperadmin?: boolean },
): { isAdmin: boolean; isSuperadmin: boolean } {
  let isAdmin = vstup.isAdmin ?? stavajici.isAdmin;
  let isSuperadmin = vstup.isSuperadmin ?? stavajici.isSuperadmin;
  if (vstup.isSuperadmin === true) {
    isAdmin = true;
    isSuperadmin = true;
  }
  if (!isAdmin) {
    isSuperadmin = false;
  }
  return { isAdmin, isSuperadmin };
}

/** DB řádek → veřejný ApiUser. Hash se záměrně nikdy nekopíruje. */
export function toApiUser(radek: DbUserRow): ApiUser {
  const role: Role = isKnownRole(radek.role) ? radek.role : "clen";
  const isSuperadmin = radek.isSuperadmin === true;
  const authRole: AuthRole = authRoleZRadku(radek.isAdmin, isSuperadmin);
  const trio = ctiTrioZRadku(radek);
  return {
    id: radek.id as UserId,
    email: radek.email,
    jmeno: radek.jmeno,
    prijmeni: radek.prijmeni.trim().length > 0 ? radek.prijmeni : undefined,
    telefon: radek.telefon,
    discordNick: radek.discordNick,
    role,
    authRole,
    clenstvi: trio.clenstvi,
    funkce: trio.funkce,
    isAdmin: trio.isAdmin,
    isSuperadmin,
    stravaId: radek.stravaId,
    // Step 3 profil (migrace 0015) — fallbacky drží i řádky z doby před
    // migrací (server mapuje s typeof-guards, nikdy nevyhazuje).
    avatarUrl: typeof radek.avatarUrl === "string" ? radek.avatarUrl : null,
    bio: typeof radek.bio === "string" ? radek.bio : "",
    oblibenaBarva: typeof radek.oblibenaBarva === "string" ? radek.oblibenaBarva : "",
    narozeniny: typeof radek.narozeniny === "string" ? radek.narozeniny : null,
    // Škola / třída (DB NOT NULL DEFAULT '') — aditivně optional v ApiUser,
    // server mapuje s typeof-guard fallbackem '' (round-trip ulož → reload drží).
    skola: typeof radek.skola === "string" ? radek.skola : "",
    trida: typeof radek.trida === "string" ? radek.trida : "",
    createdAt: radek.createdAt.toISOString(),
    updatedAt: radek.updatedAt.toISOString(),
  };
}

/**
 * Dual-write mirror: 3D trio → stará `role` (jediná hodnota).
 * Pořadí je normativní: isAdmin → 'admin'; aktivní + vedení → 'vedeni';
 * aktivní + rada → 'clen-rady'; aktivní → 'aktivni-clen'; jinak 'clen'.
 * Čistá funkce bez DB — používá ji registr + PATCH users atomicky
 * v témže UPDATE (trio + mirror role najednou, nikdy odděleně).
 */
export function trioNaRoli(profil: ClenskyProfil): Role {
  if (profil.isAdmin) return "admin";
  if (profil.clenstvi === "aktivni_clen" && profil.funkce === "vedeni")
    return "vedeni";
  if (profil.clenstvi === "aktivni_clen" && profil.funkce === "rada")
    return "clen-rady";
  if (profil.clenstvi === "aktivni_clen") return "aktivni-clen";
  return "clen";
}

/** Bezpečné čtení 3D tria z DB řádku (neznámé hodnoty → bezpečný default). */
function ctiTrioZRadku(radek: DbUserRow): ClenskyProfil {
  const clenstvi: Clenstvi =
    radek.clenstvi === "aktivni_clen" ? "aktivni_clen" : "clen";
  const funkce: Funkce =
    radek.funkce === "vedeni" || radek.funkce === "rada"
      ? radek.funkce
      : null;
  return { clenstvi, funkce, isAdmin: radek.isAdmin };
}

/** True when no row has is_admin. The public codes route does not call this. */
export async function jeSystemBezAdmina(): Promise<boolean> {
  const db = getDb();
  const admini = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`${users.isAdmin} = TRUE`)
    .limit(1);
  return admini.length === 0;
}

async function najdiUzivatelePodleId(id: string): Promise<DbUserRow | null> {
  const db = getDb();
  const nalezeni = await db.select().from(users).where(sql`${users.id} = ${id}::uuid`).limit(1);
  const prvni = nalezeni[0];
  return prvni === undefined ? null : prvni;
}

/**
 * Middleware: vyžaduje platnou session (cookie nebo Bearer).
 * Bez session → 401 NEPRIHLASEN. Roli čte čerstvě z DB.
 */
export async function vyzadujPrihlaseni(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = ctiTokenZRequestu(req);
  if (token === null) {
    posliChybu(res, "NEPRIHLASEN", "Nejsi přihlášený. Přihlas se a zkus to znovu.");
    return;
  }
  const userId = overToken(token);
  if (userId === null) {
    posliChybu(res, "NEPRIHLASEN", "Přihlášení vypršelo. Přihlas se znovu.");
    return;
  }
  let radek: DbUserRow | null;
  try {
    radek = await najdiUzivatelePodleId(userId);
  } catch {
    posliChybu(res, "VNITRNI_CHYBA", "Něco se pokazilo. Zkus to prosím později.");
    return;
  }
  if (radek === null) {
    posliChybu(res, "NEPRIHLASEN", "Účet už neexistuje. Přihlas se znovu.");
    return;
  }
  const role: Role = isKnownRole(radek.role) ? radek.role : "clen";
  const trio = ctiTrioZRadku(radek);
  const isSuperadmin = radek.isSuperadmin === true;
  (req as AutentizovanyRequest).uzivatel = {
    id: radek.id,
    email: radek.email,
    role,
    authRole: authRoleZRadku(trio.isAdmin, isSuperadmin),
    clenstvi: trio.clenstvi,
    funkce: trio.funkce,
    isAdmin: trio.isAdmin,
    isSuperadmin,
  };
  next();
}

/**
 * Volitelné přihlášení pro PUBLIC routy s personalizací (Step 1 meta).
 * Vrátí session uživatele, nebo null pro anonyma — NIKDY neposílá 401.
 * Token i trio čte stejně jako `vyzadujPrihlaseni` (čerstvě z DB, nikdy z tokenu).
 */
export async function ctiVolitelnehoUzivatele(
  req: Request,
): Promise<SessionUzivatel | null> {
  const token = ctiTokenZRequestu(req);
  if (token === null) return null;
  const userId = overToken(token);
  if (userId === null) return null;
  let radek: DbUserRow | null;
  try {
    radek = await najdiUzivatelePodleId(userId);
  } catch {
    return null;
  }
  if (radek === null) return null;
  const role: Role = isKnownRole(radek.role) ? radek.role : "clen";
  const trio = ctiTrioZRadku(radek);
  const isSuperadmin = radek.isSuperadmin === true;
  return {
    id: radek.id,
    email: radek.email,
    role,
    authRole: authRoleZRadku(trio.isAdmin, isSuperadmin),
    clenstvi: trio.clenstvi,
    funkce: trio.funkce,
    isAdmin: trio.isAdmin,
    isSuperadmin,
  };
}

/**
 * Middleware: vyžaduje session s čerstvým `is_admin` nebo `is_superadmin`.
 * SUPERADMIN prochází (výpravy, kódy, fotky). Bez session → 401,
 * přihlášený bez admin příznaku → 403 ZAKAZANO.
 */
export function vyzadujAdmina(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  void (async (): Promise<void> => {
    await vyzadujPrihlaseni(req, res, () => {
      const uzivatel = (req as AutentizovanyRequest).uzivatel;
      if (!uzivatel.isAdmin && !uzivatel.isSuperadmin) {
        posliChybu(res, "ZAKAZANO", "Tuhle akci může jen admin.");
        return;
      }
      next();
    });
  })();
}

/**
 * Middleware: jen čerstvé `is_superadmin` z DB.
 * Bez session → 401 NEPRIHLASEN, admin bez superadmin bitu → 403.
 */
export function vyzadujSuperadmina(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  void (async (): Promise<void> => {
    await vyzadujPrihlaseni(req, res, () => {
      const uzivatel = (req as AutentizovanyRequest).uzivatel;
      if (!uzivatel.isSuperadmin) {
        posliChybu(res, "ZAKAZANO", "Tuhle akci může jen hlavní admin.");
        return;
      }
      next();
    });
  })();
}

/**
 * Middleware: dual-guard pro mutující expedice-routy.
 * Projde, když úroveň uživatele (z tria čteného čerstvě z DB) splní
 * nastavení `akceVypravy`; admin projde vždy.
 * Bez session → 401 NEPRIHLASEN, jinak bez práva → 403 ZAKAZANO.
 */
export function vyzadujSpravceVyprav(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  void (async (): Promise<void> => {
    await vyzadujPrihlaseni(req, res, () => {
      const uzivatel = (req as AutentizovanyRequest).uzivatel;
      void (async (): Promise<void> => {
        // Úroveň pro výpravy a schůzky nastavuje hlavní admin (opravneni.ts).
        if (!(await maOpravneni(getDb(), uzivatel, "akceVypravy"))) {
          posliChybu(res, "ZAKAZANO", "K téhle akci nemáš oprávnění.");
          return;
        }
        next();
      })();
    });
  })();
}

/** `zustat` keeps the 7-day cookie. Otherwise the cookie dies with the browser session. */
export function volbySessionCookie(zustat: boolean): { maxAge?: number } {
  if (!zustat) return {};
  return { maxAge: SESSION_MAX_AGE_MS };
}

/** Nastaví httpOnly session cookie (JWT). Výchozí `zustat` drží dnešních 7 dní. */
export function nastavSessionCookie(res: Response, token: string, zustat = true): void {
  const produkce = jeProdukce();
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: produkce,
    path: "/",
    ...volbySessionCookie(zustat),
  });
}

/** Smaže session cookie (odhlášení). */
export function smazSessionCookie(res: Response): void {
  const produkce = jeProdukce();
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: produkce,
    path: "/",
  });
}
