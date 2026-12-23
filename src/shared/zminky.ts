/**
 * Mention tokens in global chats. The message text is the only source.
 * Role tokens use a hyphen so they stay one word. A person is @user:<uuid>.
 */

const UUID =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

const TOKEN = `everyone|aktivni-clen|clen|rada|vedeni|admin|user:${UUID}`;

const PRED = "(^|[\\s(])";
const ZA = "(?=$|[\\s.,!?;:)])";

const VZOR = new RegExp(`${PRED}@(${TOKEN})${ZA}`, "g");

/** A person token anywhere in the text, so an id never leaks to the reader. */
const VZOR_OSOBY = new RegExp(`@user:(${UUID})`, "g");

export type DruhZminky =
  | "everyone"
  | "clen"
  | "aktivni-clen"
  | "rada"
  | "vedeni"
  | "admin"
  | "uzivatel";

export interface Zminka {
  druh: DruhZminky;
  userId?: string;
}

export interface ClenProZminku {
  id: string;
  clenstvi: string;
  funkce: string | null;
  isAdmin: boolean;
  isSuperadmin: boolean;
}

export interface NabidkaZminky {
  token: string;
  popisek: string;
}

export const ROLE_ZMINKY: readonly NabidkaZminky[] = [
  { token: "@everyone", popisek: "Všichni" },
  { token: "@clen", popisek: "Člen" },
  { token: "@aktivni-clen", popisek: "Aktivní člen" },
  { token: "@rada", popisek: "Rada" },
  { token: "@vedeni", popisek: "Vedení" },
  { token: "@admin", popisek: "Admin" },
];

export type CastZpravy =
  | { druh: "text"; text: string }
  | { druh: "zminka"; klic: string; popisek: string };

function klicZminky(token: string): string {
  return token.startsWith("user:") ? `user:${token.slice(5).toLowerCase()}` : token;
}

export function rozparsujZminky(text: string): Zminka[] {
  const videne = new Set<string>();
  const vysledek: Zminka[] = [];
  for (const shoda of text.matchAll(VZOR)) {
    const token = shoda[2];
    if (token === undefined) continue;
    const klic = klicZminky(token);
    if (videne.has(klic)) continue;
    videne.add(klic);
    if (klic.startsWith("user:")) {
      vysledek.push({ druh: "uzivatel", userId: klic.slice(5) });
      continue;
    }
    vysledek.push({ druh: klic as DruhZminky });
  }
  return vysledek;
}

/** Who should be notified. The author is never included. */
export function idPrijemcu(
  zminky: readonly Zminka[],
  lide: readonly ClenProZminku[],
  autorId: string,
): string[] {
  const cile = new Set<string>();
  const autor = autorId.toLowerCase();
  for (const zminka of zminky) {
    for (const clovek of lide) {
      const id = clovek.id.toLowerCase();
      if (id === autor) continue;
      if (zminka.druh === "everyone") cile.add(id);
      else if (zminka.druh === "clen" && clovek.clenstvi === "clen") cile.add(id);
      else if (zminka.druh === "aktivni-clen" && clovek.clenstvi === "aktivni_clen") cile.add(id);
      else if (zminka.druh === "rada" && clovek.funkce === "rada") cile.add(id);
      else if (zminka.druh === "vedeni" && clovek.funkce === "vedeni") cile.add(id);
      else if (zminka.druh === "admin" && (clovek.isAdmin || clovek.isSuperadmin)) cile.add(id);
      else if (zminka.druh === "uzivatel" && zminka.userId === id) cile.add(id);
    }
  }
  return [...cile];
}

export function popisekZminky(
  klic: string,
  jmena: Readonly<Record<string, string>> = {},
): string {
  if (klic === "everyone") return "Všichni";
  if (klic === "clen") return "Člen";
  if (klic === "aktivni-clen") return "Aktivní člen";
  if (klic === "rada") return "Rada";
  if (klic === "vedeni") return "Vedení";
  if (klic === "admin") return "Admin";
  if (klic.startsWith("user:")) return jmena[klic.slice(5)] ?? "Člen";
  return klic;
}

/** Names by lowercase account id. */
export function jmenaPodleId(
  lide: readonly { id: string; jmeno: string }[],
): Record<string, string> {
  const jmena: Record<string, string> = {};
  for (const clovek of lide) jmena[clovek.id.toLowerCase()] = clovek.jmeno;
  return jmena;
}

/** Plain text for quotes, previews, copying and notifications: @user:<id> → @Jan Novák. */
export function zminkyNaJmena(
  text: string,
  jmena: Readonly<Record<string, string>> = {},
): string {
  return text.replace(VZOR_OSOBY, (_token, id: string) => `@${jmena[id.toLowerCase()] ?? "Člen"}`);
}

/** One-line preview. A person token cut by the limit is dropped whole. */
export function zkratSeZminkami(text: string, max = 140): string {
  if (text.length <= max) return text;
  const zkraceny = text.slice(0, max - 3);
  const posledni = zkraceny.lastIndexOf("@user:");
  // "@user:" + 36 characters of the id.
  const useknuta = posledni >= 0 && zkraceny.length - posledni < 42;
  return `${(useknuta ? zkraceny.slice(0, posledni) : zkraceny).trimEnd()}…`;
}

/**
 * Message text for the composer: people show as names. `vybrane` remembers
 * who each name stands for. An unknown person keeps the token, so saving
 * an edit never loses the mention.
 */
export function zpravaDoPole(
  text: string,
  jmena: Readonly<Record<string, string>>,
): { text: string; vybrane: Map<string, string> } {
  const vybrane = new Map<string, string>();
  const vPoli = text.replace(VZOR_OSOBY, (token: string, id: string) => {
    const jmeno = jmena[id.toLowerCase()];
    if (jmeno === undefined) return token;
    vybrane.set(jmeno, id.toLowerCase());
    return `@${jmeno}`;
  });
  return { text: vPoli, vybrane };
}

/** Name → account id. Picked people win; a name shared by more members does not count. */
function idPodleJmena(
  vybrane: ReadonlyMap<string, string>,
  lide: readonly { id: string; jmeno: string }[],
): Map<string, string> {
  const podleJmena = new Map<string, string | null>();
  for (const clovek of lide) {
    if (clovek.jmeno.length === 0) continue;
    podleJmena.set(clovek.jmeno, podleJmena.has(clovek.jmeno) ? null : clovek.id);
  }
  for (const [jmeno, id] of vybrane) podleJmena.set(jmeno, id);
  const vysledek = new Map<string, string>();
  for (const [jmeno, id] of podleJmena) if (id !== null) vysledek.set(jmeno, id);
  return vysledek;
}

/** Regex alternatives, longest first: "Jan Novák" must win over "Jan". */
function vzoryJmen(podleJmena: ReadonlyMap<string, string>): string[] {
  return [...podleJmena.keys()]
    .sort((a, b) => b.length - a.length)
    .map((jmeno) => jmeno.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
}

/** Composer text split for highlighting. The pieces join back to the same text. */
export function castiPole(
  text: string,
  vybrane: ReadonlyMap<string, string>,
  lide: readonly { id: string; jmeno: string }[],
): { text: string; zminka: boolean }[] {
  const vzory = [...vzoryJmen(idPodleJmena(vybrane, lide)), TOKEN];
  const casti: { text: string; zminka: boolean }[] = [];
  let od = 0;
  for (const shoda of text.matchAll(new RegExp(`${PRED}@(${vzory.join("|")})${ZA}`, "g"))) {
    const zacatek = shoda.index + (shoda[1] ?? "").length;
    const konec = shoda.index + shoda[0].length;
    if (zacatek > od) casti.push({ text: text.slice(od, zacatek), zminka: false });
    casti.push({ text: text.slice(zacatek, konec), zminka: true });
    od = konec;
  }
  if (od < text.length) casti.push({ text: text.slice(od), zminka: false });
  return casti;
}

/**
 * Composer text back to the stored form. Picked people win; a name typed by
 * hand counts only when exactly one member has it.
 */
export function poleDoZpravy(
  text: string,
  vybrane: ReadonlyMap<string, string>,
  lide: readonly { id: string; jmeno: string }[],
): string {
  const podleJmena = idPodleJmena(vybrane, lide);
  const vzory = vzoryJmen(podleJmena);
  if (vzory.length === 0) return text;
  return text.replace(
    new RegExp(`${PRED}@(${vzory.join("|")})${ZA}`, "g"),
    (cele: string, pred: string, jmeno: string) => {
      const id = podleJmena.get(jmeno);
      return typeof id === "string" ? `${pred}@user:${id}` : cele;
    },
  );
}

/** Split a message so mentions can render as chips without HTML. */
export function castiZpravy(
  text: string,
  jmena: Readonly<Record<string, string>> = {},
): CastZpravy[] {
  const casti: CastZpravy[] = [];
  let od = 0;
  for (const shoda of text.matchAll(VZOR)) {
    const index = shoda.index ?? 0;
    const predpona = shoda[1] ?? "";
    const token = shoda[2];
    if (token === undefined) continue;
    const zacatek = index + predpona.length;
    if (zacatek > od) casti.push({ druh: "text", text: text.slice(od, zacatek) });
    const klic = klicZminky(token);
    casti.push({ druh: "zminka", klic, popisek: popisekZminky(klic, jmena) });
    od = zacatek + 1 + token.length;
  }
  if (od < text.length) casti.push({ druh: "text", text: text.slice(od) });
  if (casti.length === 0) casti.push({ druh: "text", text });
  return casti;
}

/** The @ fragment the caret is still typing, if any. */
export function rozpracovanaZminka(
  text: string,
  caret: number,
): { od: number; dotaz: string } | null {
  const doCaret = text.slice(0, Math.max(0, caret));
  const shoda = /(^|[\s])@([^\s@]*)$/.exec(doCaret);
  if (shoda === null || shoda.index === undefined) return null;
  return { od: shoda.index + shoda[1].length, dotaz: (shoda[2] ?? "").toLowerCase() };
}

export function nabidkyZminky(
  dotaz: string,
  lide: readonly { id: string; jmeno: string }[],
): NabidkaZminky[] {
  const q = dotaz.trim().toLowerCase();
  const role = ROLE_ZMINKY.filter(
    (nabidka) =>
      q.length === 0 ||
      nabidka.token.slice(1).toLowerCase().startsWith(q) ||
      nabidka.popisek.toLowerCase().startsWith(q),
  );
  const osoby = lide
    .filter((clovek) => q.length === 0 || clovek.jmeno.toLowerCase().includes(q))
    .slice(0, 8)
    .map((clovek) => ({ token: `@user:${clovek.id}`, popisek: clovek.jmeno }));
  return [...role, ...osoby].slice(0, 12);
}

export function vlozZminku(text: string, od: number, caret: number, token: string): string {
  const pred = text.slice(0, od);
  const za = text.slice(Math.max(od, caret)).replace(/^\s/, "");
  return `${pred}${token} ${za}`;
}
