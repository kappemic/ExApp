/**
 * Discord settings contract (admin only).
 *
 * Which messages go to the club channel, whether the server has a webhook,
 * how the last send went, and a test message. The webhook URL itself lives
 * only in the server env and never appears in a request or response.
 */

export const DISCORD_NASTAVENI_PATH = "/api/discord/nastaveni" as const;
export const DISCORD_TEST_PATH = "/api/discord/test" as const;

/** Druhy zpráv, které jdou na Discord. */
export type DruhDiscordZpravy =
  | "novaVyprava"
  | "zmenaVypravy"
  | "zrusenaVyprava"
  | "oznameni"
  | "dulezite"
  | "test";

/** Přepínače jednotlivých zpráv (zkušební zpráva jde vždy). */
export interface DiscordNastaveni {
  novaVyprava: boolean;
  zmenaVypravy: boolean;
  zrusenaVyprava: boolean;
  oznameni: boolean;
  /** Zprávy z kanálu Důležité v chatu. */
  dulezite: boolean;
}

export const VYCHOZI_DISCORD_NASTAVENI: DiscordNastaveni = {
  novaVyprava: true,
  zmenaVypravy: true,
  zrusenaVyprava: true,
  oznameni: true,
  dulezite: true,
};

export const KLICE_DISCORD_NASTAVENI: readonly (keyof DiscordNastaveni)[] = [
  "novaVyprava",
  "zmenaVypravy",
  "zrusenaVyprava",
  "oznameni",
  "dulezite",
];

/** Stav webhooku na serveru: chybí, má špatný tvar, nebo je nastavený. */
export type StavDiscordWebhooku = "chybi" | "neplatny" | "nastaveny";

/** Poslední pokus o odeslání od startu serveru. */
export interface DiscordPosledniOdeslani {
  /** ISO čas pokusu. */
  kdy: string;
  druh: DruhDiscordZpravy;
  ok: boolean;
}

export interface DiscordNastaveniResponse {
  nastaveni: DiscordNastaveni;
  webhook: StavDiscordWebhooku;
  posledniOdeslani: DiscordPosledniOdeslani | null;
}

/** PATCH: jen poslané přepínače. */
export type UpravitDiscordNastaveniRequest = Partial<DiscordNastaveni>;

/** POST /api/discord/test → 200, nebo chyba DISCORD_NEDORUCENO / DISCORD_NENI_NASTAVENY. */
export interface DiscordTestResponse {
  ok: true;
}

function jeZaznam(hodnota: unknown): hodnota is Record<string, unknown> {
  return typeof hodnota === "object" && hodnota !== null && !Array.isArray(hodnota);
}

const DRUHY: readonly DruhDiscordZpravy[] = [
  "novaVyprava",
  "zmenaVypravy",
  "zrusenaVyprava",
  "oznameni",
  "dulezite",
  "test",
];

export function jeDiscordNastaveniOdpoved(hodnota: unknown): hodnota is DiscordNastaveniResponse {
  if (!jeZaznam(hodnota)) return false;
  const nastaveni = hodnota["nastaveni"];
  if (!jeZaznam(nastaveni)) return false;
  for (const klic of KLICE_DISCORD_NASTAVENI) {
    if (typeof nastaveni[klic] !== "boolean") return false;
  }
  const webhook = hodnota["webhook"];
  if (webhook !== "chybi" && webhook !== "neplatny" && webhook !== "nastaveny") return false;
  const posledni = hodnota["posledniOdeslani"];
  if (posledni === null) return true;
  if (!jeZaznam(posledni)) return false;
  return (
    typeof posledni["kdy"] === "string" &&
    typeof posledni["ok"] === "boolean" &&
    (DRUHY as readonly unknown[]).includes(posledni["druh"])
  );
}
