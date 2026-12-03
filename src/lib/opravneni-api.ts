/**
 * Client for "who sees and does what". Never throws; returns `{ ok: false,
 * chyba }` with a Czech message.
 */
import { apiBase } from "./api-base";
import { chybaZApiTela, chybyPoliZTela, ctiJsonTelo } from "./api-odpoved";
import {
  OPRAVNENI_PATH,
  jeOpravneniOdpoved,
  type OpravneniResponse,
  type UpravitOpravneniRequest,
} from "../shared/api-types";

export type OpravneniVysledek =
  | { ok: true; data: OpravneniResponse }
  | { ok: false; chyba: string; chybyPoli?: Record<string, string> };

const BEZ_PRIPOJENI = "Bez připojení to nejde. Zkus to později.";

async function zavolej(init: RequestInit): Promise<OpravneniVysledek> {
  const zaklad = apiBase();
  if (zaklad.length === 0) return { ok: false, chyba: BEZ_PRIPOJENI };
  try {
    const odpoved = await fetch(`${zaklad}${OPRAVNENI_PATH}`, {
      ...init,
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
    });
    const telo = await ctiJsonTelo(odpoved);
    if (odpoved.status === 200 && jeOpravneniOdpoved(telo)) return { ok: true, data: telo };
    const chyba = chybaZApiTela(telo);
    const chybyPoli = chybyPoliZTela(telo);
    return chybyPoli === undefined
      ? { ok: false, chyba: chyba.chyba }
      : { ok: false, chyba: chyba.chyba, chybyPoli };
  } catch {
    return { ok: false, chyba: BEZ_PRIPOJENI };
  }
}

export function nactiOpravneni(): Promise<OpravneniVysledek> {
  return zavolej({ method: "GET" });
}

export function ulozOpravneni(zmena: UpravitOpravneniRequest): Promise<OpravneniVysledek> {
  return zavolej({ method: "PATCH", body: JSON.stringify(zmena) });
}
