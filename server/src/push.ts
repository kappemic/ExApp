/**
 * Web Push for an installed PWA. A failed send never fails the request:
 * every exported function swallows its errors, callers fire it after the response.
 * VAPID keys are read only through prostredi.ts. Copy lives in push-texty.ts.
 */
import { createECDH } from "node:crypto";
import { createRequire } from "node:module";
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import type { PushSubscription, RequestOptions, SendResult } from "web-push";
import { expeditions } from "../../drizzle/schema/expeditions";
import { konverzaceKlicExpedice } from "../../drizzle/schema/konverzace_precteni";
import { participants } from "../../drizzle/schema/participants";
import { pushOdbery } from "../../drizzle/schema/push_odbery";
import { users } from "../../drizzle/schema/users";
import { vypravyPripominky } from "../../drizzle/schema/vypravy_pripominky";
import { idPrijemcu, rozparsujZminky, type ClenProZminku } from "../../src/shared/zminky";
import { getDb } from "./db";
import { ctiVerejnouAdresuAplikace, type ZmenaPoleVypravy } from "./discord";
import { idNahradniku, type Posun } from "./nahradnici";
import { ctiEnv } from "./prostredi";
import {
  duvodOdmitnuti,
  jeCasNaPripominku,
  prijemciBezAutora,
  teloNoveVypravy,
  teloPosunuNahradnika,
  teloPrihlaseni,
  teloPripominky,
  teloSoukrome,
  teloZmenySchuzky,
  teloZmenyVypravy,
  teloZminky,
  teloZruseniSchuzky,
  teloZruseniVypravy,
  vyberVapidSubject,
  zitrekVPraze,
  type PushTelo,
} from "./push-texty";

import type { SchuzkaProOznameni, ZmenaPoleSchuzky } from "./schuzky";
import { jePushSluzba } from "./push-sluzby";
import { ponechZajemce, type UrceniOznameni } from "./volby-oznameni";
import { textSeJmeny } from "./zminky-jmena";

export type { PushTelo } from "./push-texty";

const webpush = createRequire(import.meta.url)("web-push") as {
  setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
  sendNotification(
    subscription: PushSubscription,
    payload?: string | Buffer | null,
    options?: RequestOptions,
  ): Promise<SendResult>;
};

interface Vapid {
  publicKey: string;
  privateKey: string;
  subject: string;
}

function ctiVapid(): Vapid | null {
  const publicKey = ctiEnv("VAPID_PUBLIC_KEY")?.trim() ?? "";
  const privateKey = ctiEnv("VAPID_PRIVATE_KEY")?.trim() ?? "";
  const subject = vyberVapidSubject(ctiVerejnouAdresuAplikace(), ctiEnv("VAPID_SUBJECT") ?? "");
  if (publicKey.length === 0 || privateKey.length === 0 || subject.length === 0) return null;
  return { publicKey, privateKey, subject };
}

/** False when the two VAPID variables come from different pairs: every push service then refuses the signature. */
export function sediParKlicu(publicKey: string, privateKey: string): boolean {
  try {
    const par = createECDH("prime256v1");
    par.setPrivateKey(Buffer.from(privateKey, "base64url"));
    return par.getPublicKey().equals(Buffer.from(publicKey, "base64url"));
  } catch {
    return false;
  }
}

export function verejnyKlicPush(): string | null {
  return ctiVapid()?.publicKey ?? null;
}

function kodOdpovedi(chyba: unknown): number | null {
  if (typeof chyba !== "object" || chyba === null) return null;
  const status = (chyba as { statusCode?: unknown }).statusCode;
  return typeof status === "number" ? status : null;
}

function duvodChyby(chyba: unknown): string | null {
  if (typeof chyba !== "object" || chyba === null) return null;
  return duvodOdmitnuti((chyba as { body?: unknown }).body);
}

/** Jediná cesta k zařízení. `urceni` je povinné, aby na volby člena nešlo zapomenout. */
async function odesli(
  adresati: readonly string[],
  urceni: UrceniOznameni,
  telo: PushTelo,
): Promise<void> {
  if (adresati.length === 0) return;
  const vapid = ctiVapid();
  if (vapid === null) {
    console.warn(JSON.stringify({ event: "push_preskocen", duvod: "chybi_vapid" }));
    return;
  }
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  const db = getDb();
  const prijemci = await ponechZajemce(db, adresati, urceni);
  if (prijemci.length === 0) return;
  // Rows saved before the host check may hold any address.
  const odbery = (
    await db
      .select()
      .from(pushOdbery)
      .where(inArray(pushOdbery.userId, prijemci))
  ).filter((odber) => jePushSluzba(odber.endpoint));
  await Promise.all(
    odbery.map(async (odber) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: odber.endpoint,
            keys: { p256dh: odber.p256dh, auth: odber.auth },
          },
          JSON.stringify(telo),
          // "normal" may wait until a sleeping Android phone wakes up.
          { TTL: 60 * 60 * 12, urgency: "high" },
        );
      } catch (chyba: unknown) {
        const kod = kodOdpovedi(chyba);
        if (kod === 404 || kod === 410) {
          await db.delete(pushOdbery).where(eq(pushOdbery.id, odber.id));
          return;
        }
        // Only the push service host: the full endpoint lets anyone address the device.
        console.warn(
          JSON.stringify({
            event: "push_neodeslan",
            kod,
            duvod: duvodChyby(chyba),
            sluzba: new URL(odber.endpoint).host,
          }),
        );
      }
    }),
  );
}

/**
 * Confirmation right after the switch is turned on. Unlike the other sends it
 * reports the result, so a wrong key shows up at once and not as silence.
 */
export async function posliZkousku(
  userId: string,
  endpoint: string,
): Promise<{ ok: true } | { ok: false; kod: number | null; duvod: string | null }> {
  const vapid = ctiVapid();
  if (vapid === null) return { ok: false, kod: null, duvod: null };
  const [odber] = await getDb()
    .select()
    .from(pushOdbery)
    .where(and(eq(pushOdbery.userId, userId), eq(pushOdbery.endpoint, endpoint)));
  if (odber === undefined || !jePushSluzba(odber.endpoint)) return { ok: false, kod: null, duvod: null };
  const telo: PushTelo = {
    title: "Oznámení jsou zapnutá",
    body: "Takhle ti přijde zmínka nebo soukromá zpráva.",
    url: "/chat",
  };
  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    await webpush.sendNotification(
      { endpoint: odber.endpoint, keys: { p256dh: odber.p256dh, auth: odber.auth } },
      JSON.stringify(telo),
      { TTL: 60, urgency: "high" },
    );
    return { ok: true };
  } catch (chyba: unknown) {
    const kod = kodOdpovedi(chyba);
    const duvod = sediParKlicu(vapid.publicKey, vapid.privateKey) ? duvodChyby(chyba) : "VapidKliceNesedi";
    console.warn(
      JSON.stringify({
        event: "push_neodeslan",
        zdroj: "zkouska",
        kod,
        duvod,
        sluzba: new URL(odber.endpoint).host,
      }),
    );
    return { ok: false, kod, duvod };
  }
}

async function bezpecne(akce: () => Promise<void>): Promise<void> {
  try {
    await akce();
  } catch (chyba: unknown) {
    // Push is best effort; the request already succeeded. The name only: messages may hold keys.
    console.warn(
      JSON.stringify({ event: "push_selhal", typ: chyba instanceof Error ? chyba.name : "neznama" }),
    );
  }
}

/** Signed-up accounts of a trip (status prihlasen), legacy clen rows skipped. */
export async function idPrihlasenych(vypravaId: string): Promise<string[]> {
  const radky = await getDb()
    .select({ userId: participants.userId })
    .from(participants)
    .where(
      and(
        eq(participants.expeditionId, vypravaId),
        eq(participants.status, "prihlasen"),
        isNotNull(participants.userId),
      ),
    );
  return radky.flatMap((radek) => (radek.userId === null ? [] : [radek.userId]));
}

/** Mention notifications for General, Důležité and a trip discussion. */
export async function oznameZminky(vstup: {
  text: string;
  autorId: string;
  autorJmeno: string;
  kanal: "general" | "dulezite" | "expedice";
  vyprava?: { id: string; nazev: string };
}): Promise<void> {
  await bezpecne(async () => {
    const zminky = rozparsujZminky(vstup.text);
    if (zminky.length === 0) return;
    const radky = await getDb()
      .select({
        id: users.id,
        clenstvi: users.clenstvi,
        funkce: users.funkce,
        isAdmin: users.isAdmin,
        isSuperadmin: users.isSuperadmin,
      })
      .from(users);
    const lide: ClenProZminku[] = radky.map((radek) => ({
      id: radek.id,
      clenstvi: radek.clenstvi,
      funkce: radek.funkce,
      isAdmin: radek.isAdmin,
      isSuperadmin: radek.isSuperadmin,
    }));
    const prijemci = idPrijemcu(zminky, lide, vstup.autorId);
    await odesli(
      prijemci,
      {
        druh: "zminky",
        konverzace: vstup.vyprava === undefined ? vstup.kanal : konverzaceKlicExpedice(vstup.vyprava.id),
      },
      teloZminky({
        kanal: vstup.kanal,
        autorJmeno: vstup.autorJmeno,
        text: await textSeJmeny(vstup.text),
        ...(vstup.vyprava === undefined ? {} : { vyprava: vstup.vyprava }),
      }),
    );
  });
}

/** Private message wakes the other person. */
export async function oznameSoukromou(vstup: {
  partnerId: string;
  autorJmeno: string;
  text: string;
  klic: string;
}): Promise<void> {
  await bezpecne(async () => {
    const text = await textSeJmeny(vstup.text);
    const telo = teloSoukrome({ autorJmeno: vstup.autorJmeno, text, klic: vstup.klic });
    await odesli(
      [vstup.partnerId],
      { druh: "soukrome", konverzace: vstup.klic.toLowerCase() },
      { ...telo, klic: vstup.klic },
    );
  });
}

/** Sign-up or sign-off goes only to the trip organiser, never to themselves. */
export async function oznamPrihlaseniOrganizatorovi(vstup: {
  akce: "prihlaseni" | "odhlaseni";
  vyprava: { id: string; nazev: string; organizatorId: string | null; kapacitaCelkem: number };
  ucastnikId: string;
  jmeno: string;
  pocet: number;
  vzkaz?: string | null;
}): Promise<void> {
  await bezpecne(async () => {
    const prijemci = prijemciBezAutora([vstup.vyprava.organizatorId], vstup.ucastnikId);
    await odesli(
      prijemci,
      { druh: "prihlasky" },
      teloPrihlaseni({
        akce: vstup.akce,
        vypravaId: vstup.vyprava.id,
        nazev: vstup.vyprava.nazev,
        jmeno: vstup.jmeno,
        pocet: vstup.pocet,
        kapacita: vstup.vyprava.kapacitaCelkem,
        vzkaz: vstup.vzkaz,
      }),
    );
  });
}

/** Náhradníci, kteří právě dostali místo, a s nimi organizátor. */
export async function oznamPosunNahradniku(posuny: readonly Posun[]): Promise<void> {
  for (const { expeditionId, userIds } of posuny) {
    await bezpecne(async () => {
      if (userIds.length === 0) return;
      const db = getDb();
      const [vyprava] = await db.select().from(expeditions).where(eq(expeditions.id, expeditionId));
      if (vyprava === undefined) return;
      await odesli(userIds, { druh: "vzdy" }, teloPosunuNahradnika(vyprava));
      const lide = await db
        .select({ id: users.id, jmeno: users.jmeno, prijmeni: users.prijmeni })
        .from(users)
        .where(inArray(users.id, userIds));
      for (const clovek of lide) {
        await oznamPrihlaseniOrganizatorovi({
          akce: "prihlaseni",
          vyprava,
          ucastnikId: clovek.id,
          jmeno: `${clovek.jmeno} ${clovek.prijmeni}`.trim(),
          pocet: vyprava.kapacitaPrihlaseno,
        });
      }
    });
  }
}

async function vsichniKrome(autorId: string): Promise<string[]> {
  const radky = await getDb().select({ id: users.id }).from(users);
  return prijemciBezAutora(
    radky.map((radek) => radek.id),
    autorId,
  );
}

/** New trip for every account except its author. */
export async function oznamNovouVypravu(vstup: {
  id: string;
  nazev: string;
  datum: string;
  datumDo: string | null;
  /** Organiser name shown in the notification. */
  porada: string;
  autorId: string;
}): Promise<void> {
  await bezpecne(async () => {
    await odesli(await vsichniKrome(vstup.autorId), { druh: "noveVypravy" }, teloNoveVypravy(vstup));
  });
}

/** Na schůzky se nikdo nepřihlašuje, změna jde proto všem kromě autora. */
export async function oznamZmenuSchuzky(vstup: {
  nazev: string;
  zmeny: readonly ZmenaPoleSchuzky[];
  autorId: string;
}): Promise<void> {
  await bezpecne(async () => {
    if (vstup.zmeny.length === 0) return;
    await odesli(await vsichniKrome(vstup.autorId), { druh: "schuzky" }, teloZmenySchuzky(vstup));
  });
}

/** Zrušená schůzka, nebo jen její `vyskyt`, pro všechny kromě autora. */
export async function oznamZruseniSchuzky(vstup: {
  schuzka: SchuzkaProOznameni;
  vyskyt?: string;
  autorId: string;
}): Promise<void> {
  await bezpecne(async () => {
    await odesli(await vsichniKrome(vstup.autorId), { druh: "schuzky" }, teloZruseniSchuzky(vstup));
  });
}

/** Changed name, date or meeting point for everyone signed up or waiting, except the editor. */
export async function oznamZmenuVypravy(vstup: {
  id: string;
  nazev: string;
  zmeny: readonly ZmenaPoleVypravy[];
  autorId: string;
}): Promise<void> {
  await bezpecne(async () => {
    if (vstup.zmeny.length === 0) return;
    const prijemci = prijemciBezAutora(
      [...(await idPrihlasenych(vstup.id)), ...(await idNahradniku(getDb(), vstup.id))],
      vstup.autorId,
    );
    await odesli(prijemci, { druh: "zmenyVyprav" }, teloZmenyVypravy(vstup));
  });
}

/**
 * Cancelled trip. Participants are cascade-deleted with the trip,
 * so the caller reads them before the DELETE and passes them in.
 */
export async function oznamZruseniVypravy(vstup: {
  nazev: string;
  datum: string;
  datumDo: string | null;
  prijemci: readonly string[];
  autorId: string;
}): Promise<void> {
  await bezpecne(async () => {
    await odesli(prijemciBezAutora(vstup.prijemci, vstup.autorId), { druh: "zmenyVyprav" }, teloZruseniVypravy(vstup));
  });
}

/**
 * Day-before reminder for signed-up members. Runs from a timer; the
 * vypravy_pripominky row claims a trip date atomically, so restarts or a
 * second instance never send it twice. A moved trip is reminded again.
 */
export async function posliPripominkyVyprav(ted: Date = new Date()): Promise<void> {
  await bezpecne(async () => {
    if (ctiVapid() === null || !jeCasNaPripominku(ted)) return;
    const zitra = zitrekVPraze(ted);
    const db = getDb();
    const kandidati = await db
      .select({ id: expeditions.id, nazev: expeditions.nazev, sraz: expeditions.sraz })
      .from(expeditions)
      .where(and(eq(expeditions.datum, zitra), ne(expeditions.stav, "proběhlá")));
    for (const vyprava of kandidati) {
      const zabrane = await db
        .insert(vypravyPripominky)
        .values({ expeditionId: vyprava.id, datum: zitra })
        .onConflictDoUpdate({
          target: vypravyPripominky.expeditionId,
          set: { datum: zitra, odeslanoAt: new Date() },
          setWhere: sql`${vypravyPripominky.datum} IS DISTINCT FROM ${zitra}`,
        })
        .returning({ id: vypravyPripominky.expeditionId });
      if (zabrane.length === 0) continue;
      await odesli(await idPrihlasenych(vyprava.id), { druh: "zmenyVyprav" }, teloPripominky(vyprava));
    }
  });
}

/** Checks for reminders every 15 minutes; the timer never keeps the process alive. */
export function spustPripominkyVyprav(): void {
  void posliPripominkyVyprav();
  const casovac = setInterval(() => {
    void posliPripominkyVyprav();
  }, 15 * 60_000);
  casovac.unref();
}
