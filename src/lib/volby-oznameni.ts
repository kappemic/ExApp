/** Klient voleb oznámení. Nikdy nevyhazuje výjimku, chyby vrací česky. */
import {
  KONVERZACE_ZTLUMENI_PATH,
  VOLBY_OZNAMENI_PATH,
  jeDruhOznameni,
  type DruhOznameni,
  type UlozVolbuOznameniRequest,
  type ZtlumitKonverzaciRequest,
} from "../shared/api-typy/volby-oznameni";
import { apiBase } from "./api-base";
import { chybaZApiTela, ctiJsonTelo, jeRecord } from "./api-odpoved";

type Vysledek<T> = { ok: true; data: T } | { ok: false; chyba: string };

const BEZ_SPOJENI = "Nejde se spojit se serverem. Zkus to znovu.";

async function posli(cesta: string, telo?: object): Promise<Vysledek<unknown>> {
  const zaklad = apiBase();
  if (zaklad.length === 0) return { ok: false, chyba: BEZ_SPOJENI };
  try {
    const odpoved = await fetch(`${zaklad}${cesta}`, {
      method: telo === undefined ? "GET" : "PUT",
      credentials: "include",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      ...(telo === undefined ? {} : { body: JSON.stringify(telo) }),
    });
    const data = await ctiJsonTelo(odpoved);
    return odpoved.ok ? { ok: true, data } : { ok: false, chyba: chybaZApiTela(data).chyba };
  } catch {
    return { ok: false, chyba: BEZ_SPOJENI };
  }
}

function vypnuteZOdpovedi(vysledek: Vysledek<unknown>): Vysledek<DruhOznameni[]> {
  if (!vysledek.ok) return vysledek;
  const vypnute = jeRecord(vysledek.data) ? vysledek.data["vypnute"] : null;
  return Array.isArray(vypnute)
    ? { ok: true, data: vypnute.filter(jeDruhOznameni) }
    : { ok: false, chyba: BEZ_SPOJENI };
}

export async function nactiVypnutaOznameni(): Promise<Vysledek<DruhOznameni[]>> {
  return vypnuteZOdpovedi(await posli(VOLBY_OZNAMENI_PATH));
}

export async function ulozVolbuOznameni(druh: DruhOznameni, zapnuto: boolean): Promise<Vysledek<DruhOznameni[]>> {
  const telo: UlozVolbuOznameniRequest = { druh, zapnuto };
  return vypnuteZOdpovedi(await posli(VOLBY_OZNAMENI_PATH, telo));
}

export async function ztlumKonverzaci(key: string, ztlumeno: boolean): Promise<Vysledek<unknown>> {
  const telo: ZtlumitKonverzaciRequest = { key, ztlumeno };
  return await posli(KONVERZACE_ZTLUMENI_PATH, telo);
}
