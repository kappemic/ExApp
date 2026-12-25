/**
 * Klient pro detail + účast výprav (Krok 5 + Krok 4 dodatečná správa po uzavření).
 * Tenký BFF fetch-first: `VITE_API_BASE_URL` + kontrakt `src/shared/api-types.ts`.
 * Žádný secret v klientovi (jen `VITE_*`). Chyby česky, nikdy nevyhazuje
 * síťovou výjimku ven — vrací `{ ok: false, chyba }`.
 */

import { isKnownRole } from "../config/roles";
import { apiBase } from "./api-base";
import { chybaZApiTela, ctiJsonTelo } from "./api-odpoved";
import {
  jeApiChyba,
  nahradniciPath,
  odhlasitPath,
  odebratUcastnikaPath,
  prihlasitPath,
  pridatUcastnikaPoUzavreniPath,
  ucastniciPath,
  uzavritPath,
  expediceDetailPath,
  EXPEDITIONS_PATH,
  USERS_PATH,
  type ApiErrorCode,
  type ApiExpedice,
  type ApiNahradnik,
  type ApiUcastnik,
  type DochazkaZaznam,
  type OdebratUcastnikaResponse,
  type OdhlasitResponse,
  type PridatSeMeziNahradnikyResponse,
  type PridatUcastnikaPoUzavreniRequest,
  type PridatUcastnikaPoUzavreniResponse,
  type PrihlasitNaVypravuRequest,
  type PrihlasitNaVypravuResponse,
  type SmazatExpediciResponse,
  type UcastniciListResponse,
  type UpravitExpediciRequest,
  type UpravitExpediciResponse,
  type UserListItem,
  type UsersListResponse,
  type UzavritVypravuResponse,
  type ApiCestaSnimek,
  type ExpediceDetailResponse,
  type VytvoritExpediciRequest,
  type VytvoritExpediciResponse,
} from "../shared/api-types";
import type { ChybyExpedice } from "../components/expeditions/ExpeditionForm";

export type { ApiUcastnik };

/** Sjednocený výsledek mutací — úspěch nese data, chyba českou hlášku. */
export type UcastVysledek<T> =
  | { ok: true; data: T }
  | { ok: false; chyba: string; kod?: ApiErrorCode; chybyPoli?: ChybyExpedice };

/** První česká hláška pro dané pole z `details` (VALIDATION_ERROR). */
function prvniHlaska(detaily: Record<string, string[]>, pole: string): string | undefined {
  const seznam: string[] | undefined = detaily[pole];
  if (seznam === undefined || seznam.length === 0) return undefined;
  const hlaska: string | undefined = seznam[0];
  return hlaska;
}

/** Mapuje 422 `details` na pole ExpeditionForm (server je zdrojem pravdy). */
function mapujChybyPoli(telo: unknown): ChybyExpedice {
  if (!jeApiChyba(telo)) return {};
  if (telo.error.code !== "VALIDATION_ERROR") return {};
  const detaily: Record<string, string[]> = telo.error.details ?? {};
  const vysledek: ChybyExpedice = {};
  const pole: Array<"nazev" | "datum" | "datumDo" | "sraz" | "popis" | "trasaOdkaz" | "kapacitaCelkem"> = [
    "nazev",
    "datum",
    "datumDo",
    "sraz",
    "popis",
    "trasaOdkaz",
    "kapacitaCelkem",
  ];
  for (const klic of pole) {
    const hlaska: string | undefined = prvniHlaska(detaily, klic);
    if (hlaska !== undefined) vysledek[klic] = hlaska;
  }
  return vysledek;
}

interface FetchVysledek {
  status: number;
  telo: unknown;
}

/** Jednotné volání BFF se session cookie. `null` = bez backendu / síť padla. */
async function volej(
  cesta: string,
  metoda: "GET" | "POST" | "PATCH" | "DELETE",
  payload?:
    | VytvoritExpediciRequest
    | UpravitExpediciRequest
    | PridatUcastnikaPoUzavreniRequest
    | PrihlasitNaVypravuRequest
    | { dochazka: DochazkaZaznam[] },
): Promise<FetchVysledek | null> {
  const zaklad: string = apiBase();
  if (zaklad.length === 0) return null;
  try {
    const odpoved: Response = await fetch(`${zaklad}${cesta}`, {
      method: metoda,
      credentials: "include",
      headers:
        payload === undefined
          ? { Accept: "application/json" }
          : { "Content-Type": "application/json", Accept: "application/json" },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    return { status: odpoved.status, telo: await ctiJsonTelo(odpoved) };
  } catch {
    return null;
  }
}

function jeUcastniciOdpoved(telo: unknown): telo is UcastniciListResponse {
  if (typeof telo !== "object" || telo === null) return false;
  const kandidat = telo as Record<string, unknown>;
  return Array.isArray(kandidat["ucastnici"]);
}

/** Seznam přihlášených pro modal (vyžaduje session — bez ní 401). */
export async function nactiUcastniky(
  idVypravy: string,
): Promise<
  UcastVysledek<{ ucastnici: ApiUcastnik[]; expedice: ApiExpedice; nahradnici: ApiNahradnik[] | null }>
> {
  const vysledek: FetchVysledek | null = await volej(ucastniciPath(idVypravy), "GET");
  if (vysledek === null) {
    return { ok: false, chyba: "Seznam účastníků je bez připojení nedostupný." };
  }
  if (vysledek.status === 200 && jeUcastniciOdpoved(vysledek.telo)) {
    const { ucastnici, expedice, nahradnici } = vysledek.telo;
    return { ok: true, data: { ucastnici, expedice, nahradnici: nahradnici ?? null } };
  }
  return chybaZApiTela(vysledek.telo);
}

function jePrihlasitOdpoved(telo: unknown): telo is PrihlasitNaVypravuResponse {
  if (typeof telo !== "object" || telo === null) return false;
  const kandidat = telo as Record<string, unknown>;
  return typeof kandidat["ucastnik"] === "object" && typeof kandidat["expedice"] === "object";
}

/** Přihlášení sebe (USER). Bez backendu → offline hláška (žádný lokální zápis). */
export async function prihlasNaVypravu(
  idVypravy: string,
  vzkaz = "",
): Promise<UcastVysledek<PrihlasitNaVypravuResponse>> {
  const vysledek: FetchVysledek | null = await volej(
    prihlasitPath(idVypravy),
    "POST",
    vzkaz.trim().length === 0 ? undefined : { vzkaz: vzkaz.trim() },
  );
  if (vysledek === null) {
    return { ok: false, chyba: "Bez připojení se přihlásit nejde. Zkus to později." };
  }
  if ((vysledek.status === 201 || vysledek.status === 200) && jePrihlasitOdpoved(vysledek.telo)) {
    return { ok: true, data: vysledek.telo };
  }
  return chybaZApiTela(vysledek.telo);
}

function jeOdhlasitOdpoved(telo: unknown): telo is OdhlasitResponse {
  if (typeof telo !== "object" || telo === null) return false;
  const kandidat = telo as Record<string, unknown>;
  return kandidat["ok"] === true && typeof kandidat["expedice"] === "object";
}

/** Odhlášení sebe (USER, idempotentní). */
export async function odhlasZVypravy(
  idVypravy: string,
): Promise<UcastVysledek<OdhlasitResponse>> {
  const vysledek: FetchVysledek | null = await volej(odhlasitPath(idVypravy), "DELETE");
  if (vysledek === null) {
    return { ok: false, chyba: "Bez připojení se odhlásit nejde. Zkus to později." };
  }
  if (vysledek.status === 200 && jeOdhlasitOdpoved(vysledek.telo)) {
    return { ok: true, data: vysledek.telo };
  }
  return chybaZApiTela(vysledek.telo);
}

/** Zařadí mě mezi náhradníky, nebo rovnou přihlásí, když se mezitím uvolnilo místo. */
export async function pridejSeMeziNahradniky(
  idVypravy: string,
): Promise<UcastVysledek<PridatSeMeziNahradnikyResponse>> {
  const vysledek = await volej(nahradniciPath(idVypravy), "POST");
  if (vysledek === null) return { ok: false, chyba: "Bez připojení to nejde. Zkus to později." };
  if (vysledek.status === 201) return { ok: true, data: vysledek.telo as PridatSeMeziNahradnikyResponse };
  return chybaZApiTela(vysledek.telo);
}

export async function odejdiZNahradniku(idVypravy: string): Promise<UcastVysledek<{ ok: true }>> {
  const vysledek = await volej(nahradniciPath(idVypravy), "DELETE");
  if (vysledek === null) return { ok: false, chyba: "Bez připojení to nejde. Zkus to později." };
  if (vysledek.status === 200) return { ok: true, data: { ok: true } };
  return chybaZApiTela(vysledek.telo);
}

function jeUpravitOdpoved(telo: unknown): telo is UpravitExpediciResponse {
  if (typeof telo !== "object" || telo === null) return false;
  const kandidat = telo as Record<string, unknown>;
  return typeof kandidat["expedice"] === "object";
}

/**
 * Vytvoření výpravy (jen ADMIN).
 * Tenký fetch-first obal nad POST /api/expeditions → 201.
 * Bez backendu / při pádu sítě česká offline hláška (žádný lokální zápis).
 */
export async function vytvorVypravu(
  payload: VytvoritExpediciRequest,
): Promise<UcastVysledek<VytvoritExpediciResponse>> {
  const vysledek: FetchVysledek | null = await volej(EXPEDITIONS_PATH, "POST", payload);
  if (vysledek === null) {
    return { ok: false, chyba: "Bez připojení vytvořit nejde. Zkus to později." };
  }
  if ((vysledek.status === 201 || vysledek.status === 200) && jeUpravitOdpoved(vysledek.telo)) {
    return { ok: true, data: vysledek.telo };
  }
  if (vysledek.status === 422) {
    const zaklad = chybaZApiTela(vysledek.telo);
    if (!zaklad.ok) {
      return { ...zaklad, chybyPoli: mapujChybyPoli(vysledek.telo) };
    }
  }
  return chybaZApiTela(vysledek.telo);
}

function jeDetail(telo: unknown): telo is ExpediceDetailResponse {
  if (typeof telo !== "object" || telo === null) return false;
  const kandidat = telo as Record<string, unknown>;
  return typeof kandidat["expedice"] === "object" && Array.isArray(kandidat["cestaTam"]) && Array.isArray(kandidat["cestaZpet"]);
}

/** Detail including journey screenshots. Public. */
export async function nactiDetailVypravy(
  idVypravy: string,
): Promise<UcastVysledek<ExpediceDetailResponse>> {
  const vysledek: FetchVysledek | null = await volej(expediceDetailPath(idVypravy), "GET");
  if (vysledek === null) {
    return { ok: false, chyba: "Bez připojení detail nejde načíst. Zkus to později." };
  }
  if (vysledek.status === 200 && jeDetail(vysledek.telo)) {
    return { ok: true, data: vysledek.telo };
  }
  return chybaZApiTela(vysledek.telo);
}

function jeSnimky(telo: unknown): telo is { snimky: ApiCestaSnimek[] } {
  if (typeof telo !== "object" || telo === null) return false;
  return Array.isArray((telo as { snimky?: unknown }).snimky);
}

/** Upload screenshots for one direction. Empty list is a no-op success. */
export async function nahrajCestaSnimky(
  idVypravy: string,
  smer: "tam" | "zpet",
  soubory: readonly File[],
): Promise<UcastVysledek<{ snimky: ApiCestaSnimek[] }>> {
  if (soubory.length === 0) return { ok: true, data: { snimky: [] } };
  const zaklad: string = apiBase();
  if (zaklad.length === 0) {
    return { ok: false, chyba: "Bez připojení snímky nahrát nejde. Zkus to později." };
  }
  const form = new FormData();
  form.append("smer", smer);
  for (const soubor of soubory) form.append("soubor", soubor, soubor.name);
  try {
    const odpoved = await fetch(`${zaklad}/api/expeditions/${encodeURIComponent(idVypravy)}/cesta-snimky`, {
      method: "POST",
      credentials: "include",
      headers: { Accept: "application/json" },
      body: form,
    });
    const telo = await ctiJsonTelo(odpoved);
    if (odpoved.status === 201 && jeSnimky(telo)) return { ok: true, data: telo };
    return chybaZApiTela(telo);
  } catch {
    return { ok: false, chyba: "Bez připojení snímky nahrát nejde. Zkus to později." };
  }
}

export async function smazCestaSnimek(
  idVypravy: string,
  snimekId: string,
): Promise<UcastVysledek<{ ok: true }>> {
  const zaklad: string = apiBase();
  if (zaklad.length === 0) {
    return { ok: false, chyba: "Bez připojení snímek smazat nejde. Zkus to později." };
  }
  try {
    const odpoved = await fetch(
      `${zaklad}/api/expeditions/${encodeURIComponent(idVypravy)}/cesta-snimky/${encodeURIComponent(snimekId)}`,
      { method: "DELETE", credentials: "include", headers: { Accept: "application/json" } },
    );
    if (odpoved.status === 200) return { ok: true, data: { ok: true } };
    return chybaZApiTela(await ctiJsonTelo(odpoved));
  } catch {
    return { ok: false, chyba: "Bez připojení snímek smazat nejde. Zkus to později." };
  }
}

/** Úprava výpravy (jen ADMIN, PATCH sémantika). */
export async function upravVypravu(
  idVypravy: string,
  payload: UpravitExpediciRequest,
): Promise<UcastVysledek<UpravitExpediciResponse>> {
  const vysledek: FetchVysledek | null = await volej(expediceDetailPath(idVypravy), "PATCH", payload);
  if (vysledek === null) {
    return { ok: false, chyba: "Bez připojení uložit nejde. Zkus to později." };
  }
  if (vysledek.status === 200 && jeUpravitOdpoved(vysledek.telo)) {
    return { ok: true, data: vysledek.telo };
  }
  if (vysledek.status === 422) {
    const zaklad = chybaZApiTela(vysledek.telo);
    if (!zaklad.ok) {
      return { ...zaklad, chybyPoli: mapujChybyPoli(vysledek.telo) };
    }
  }
  return chybaZApiTela(vysledek.telo);
}

function jeSmazatOdpoved(telo: unknown): telo is SmazatExpediciResponse {
  if (typeof telo !== "object" || telo === null) return false;
  return (telo as Record<string, unknown>)["ok"] === true;
}

/** Smazání výpravy (jen ADMIN, CASCADE). */
export async function smazVypravu(idVypravy: string): Promise<UcastVysledek<SmazatExpediciResponse>> {
  const vysledek: FetchVysledek | null = await volej(expediceDetailPath(idVypravy), "DELETE");
  if (vysledek === null) {
    return { ok: false, chyba: "Bez připojení smazat nejde. Zkus to později." };
  }
  if (vysledek.status === 200 && jeSmazatOdpoved(vysledek.telo)) {
    return { ok: true, data: vysledek.telo };
  }
  return chybaZApiTela(vysledek.telo);
}

function jeUzavritOdpoved(telo: unknown): telo is UzavritVypravuResponse {
  if (typeof telo !== "object" || telo === null) return false;
  const kandidat = telo as Record<string, unknown>;
  return typeof kandidat["expedice"] === "object" && Array.isArray(kandidat["ucastnici"]);
}

/** Uzavření výpravy + docházka (jen ADMIN). */
export async function uzavriVypravu(
  idVypravy: string,
  dochazka: DochazkaZaznam[],
): Promise<UcastVysledek<UzavritVypravuResponse>> {
  const vysledek: FetchVysledek | null = await volej(uzavritPath(idVypravy), "PATCH", { dochazka });
  if (vysledek === null) {
    return { ok: false, chyba: "Bez připojení uzavřít nejde. Zkus to později." };
  }
  if (vysledek.status === 200 && jeUzavritOdpoved(vysledek.telo)) {
    return { ok: true, data: vysledek.telo };
  }
  return chybaZApiTela(vysledek.telo);
}

function jeUsersOdpoved(telo: unknown): telo is UsersListResponse {
  if (typeof telo !== "object" || telo === null) return false;
  const kandidat = telo as Record<string, unknown>;
  if (!Array.isArray(kandidat["users"])) return false;
  return (kandidat["users"] as unknown[]).every((polozka) => {
    if (typeof polozka !== "object" || polozka === null) return false;
    const uzivatel = polozka as Record<string, unknown>;
    if (
      typeof uzivatel["id"] !== "string" ||
      typeof uzivatel["jmeno"] !== "string" ||
      typeof uzivatel["email"] !== "string" ||
      typeof uzivatel["isSuperadmin"] !== "boolean"
    ) {
      return false;
    }
    // Starší backend bez `role` projde (fallback v UI), nová má známou roli.
    if (uzivatel["role"] === undefined) return true;
    return (
      typeof uzivatel["role"] === "string" && isKnownRole(uzivatel["role"])
    );
  });
}

/**
 * Seznam uživatelů pro admin selektor (jen ADMIN, GET /api/users).
 * Tenký fetch-first obal — bez backendu / při pádu sítě česká offline hláška.
 * Nikdy nevrací hesla ani hashe (úzký `UserListItem`).
 */
export async function nactiUzivateleProSelektor(): Promise<
  UcastVysledek<UserListItem[]>
> {
  const vysledek: FetchVysledek | null = await volej(USERS_PATH, "GET");
  if (vysledek === null) {
    return {
      ok: false,
      chyba: "Seznam uživatelů je bez připojení nedostupný.",
    };
  }
  if (vysledek.status === 200 && jeUsersOdpoved(vysledek.telo)) {
    return { ok: true, data: vysledek.telo.users };
  }
  return chybaZApiTela(vysledek.telo);
}

function jePridatUcastnikaOdpoved(telo: unknown): telo is PridatUcastnikaPoUzavreniResponse {
  if (typeof telo !== "object" || telo === null) return false;
  const kandidat = telo as Record<string, unknown>;
  return typeof kandidat["ucastnik"] === "object" && typeof kandidat["expedice"] === "object";
}

/**
 * Dodatečné přidání účastníka po uzavření (jen ADMIN, i po proběhlá).
 * Tenký fetch-first obal nad POST /:id/ucastnici — kapacita se nekontroluje.
 * Bez backendu / při pádu sítě vrací českou offline hlášku (žádný lokální zápis).
 * Úspěch → 201 (+ obranně 200), duplicita → 409 UZ_PRIHLASEN, neznámá výprava → 404.
 */
export async function pridejUcastnikaPoUzavreni(
  idVypravy: string,
  vstup: PridatUcastnikaPoUzavreniRequest,
): Promise<UcastVysledek<PridatUcastnikaPoUzavreniResponse>> {
  const vysledek: FetchVysledek | null = await volej(
    pridatUcastnikaPoUzavreniPath(idVypravy),
    "POST",
    vstup,
  );
  if (vysledek === null) {
    return { ok: false, chyba: "Bez připojení účastníka přidat nejde. Zkus to později." };
  }
  if ((vysledek.status === 201 || vysledek.status === 200) && jePridatUcastnikaOdpoved(vysledek.telo)) {
    return { ok: true, data: vysledek.telo };
  }
  return chybaZApiTela(vysledek.telo);
}

function jeOdebratUcastnikaOdpoved(telo: unknown): telo is OdebratUcastnikaResponse {
  if (typeof telo !== "object" || telo === null) return false;
  const kandidat = telo as Record<string, unknown>;
  return kandidat["ok"] === true && typeof kandidat["expedice"] === "object";
}

/**
 * Odebrání účastníka (jen ADMIN, i po proběhlá).
 * Tenký fetch-first obal nad DELETE /:id/ucastnici/:ucastnikId.
 * Úspěch → 200, opakovaný DELETE / neznámé id → 404 NENALEZENO.
 */
export async function odeberUcastnika(
  idVypravy: string,
  ucastnikId: string,
): Promise<UcastVysledek<OdebratUcastnikaResponse>> {
  const vysledek: FetchVysledek | null = await volej(
    odebratUcastnikaPath(idVypravy, ucastnikId),
    "DELETE",
  );
  if (vysledek === null) {
    return { ok: false, chyba: "Bez připojení účastníka odebrat nejde. Zkus to později." };
  }
  if (vysledek.status === 200 && jeOdebratUcastnikaOdpoved(vysledek.telo)) {
    return { ok: true, data: vysledek.telo };
  }
  return chybaZApiTela(vysledek.telo);
}
