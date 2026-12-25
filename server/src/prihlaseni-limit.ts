/**
 * Rate limits for sign-in, registration and invite codes, per minute.
 * Each action has its own counter: when the whole club signs up from one
 * address, checking codes must not use up the sign-in attempts.
 * Separate from the chat limiter so a busy thread does not lock sign-in.
 */

export const PRIHLASENI_LIMIT_ZA_MINUTU = 10;
export const PRIHLASENI_OKNO_MS = 60_000;

/** `prihlaseni`, `registrace`, `kod` and `obnova` count per IP, the rest per account. */
const LIMITY = {
  prihlaseni: PRIHLASENI_LIMIT_ZA_MINUTU,
  /** Slows down guessing one password from many addresses. */
  email: 20,
  registrace: 40,
  kod: 40,
  novyKod: 20,
  /** Setting a new password with a one-time code. */
  obnova: 10,
  obnovaEmail: 10,
} as const;

export type AkceUctu = keyof typeof LIMITY;

/** Above this many keys the expired ones are dropped, so random keys cannot fill the memory. */
const MAX_KLICU = 5_000;

const pokusy = new Map<string, number[]>();

/** Clears the in-memory counters (tests). */
export function resetPrihlaseniLimitu(): void {
  pokusy.clear();
}

function uklid(ted: number): void {
  if (pokusy.size <= MAX_KLICU) return;
  for (const [klic, casy] of pokusy) {
    if (casy.every((cas) => ted - cas > PRIHLASENI_OKNO_MS)) pokusy.delete(klic);
  }
}

/**
 * True when this attempt may proceed (the timestamp is recorded).
 * False when the window is already full.
 */
export function smiPokusOUcet(
  kdo: string,
  ted: number = Date.now(),
  akce: AkceUctu = "prihlaseni",
): boolean {
  const klic = `${akce}:${kdo.trim().length > 0 ? kdo.trim().toLowerCase() : "neznama"}`;
  const cerstve = (pokusy.get(klic) ?? []).filter((cas) => ted - cas <= PRIHLASENI_OKNO_MS);
  const smi = cerstve.length < LIMITY[akce];
  if (smi) cerstve.push(ted);
  pokusy.set(klic, cerstve);
  uklid(ted);
  return smi;
}
