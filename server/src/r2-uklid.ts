/**
 * Deletes R2 objects when the row that points at them is hard-deleted.
 * Soft-delete leaves the bytes in place until a hard delete.
 */

import { and, eq, inArray, type SQLWrapper } from "drizzle-orm";
import { ankety } from "../../drizzle/schema/ankety";
import { chatSkupiny, skupinaZpravy } from "../../drizzle/schema/chat_skupiny";
import { expediceCestaSnimky } from "../../drizzle/schema/expedice_cesta_snimky";
import { expeditions, type ExpeditionRow } from "../../drizzle/schema/expeditions";
import { photos } from "../../drizzle/schema/photos";
import { skryteZpravy } from "../../drizzle/schema/skryte_zpravy";
import { zpravaPrilohy, type DruhZpravaPrilohy } from "../../drizzle/schema/zprava_prilohy";
import { zpravy } from "../../drizzle/schema/zpravy";
import type { Db } from "./db";
import {
  ctiR2Nastaveni,
  klicAvataruZVerejneUrl,
  klicNahledu,
  klicZVerejneUrl,
  smazObjektR2,
} from "./r2-fotky";
import { prostredi } from "./prostredi";


function kliceSeSourozencem(klice: readonly string[]): string[] {
  const vse: string[] = [];
  for (const klic of klice) {
    vse.push(klic);
    const nahled = klicNahledu(klic);
    if (nahled !== null) vse.push(nahled);
  }
  return vse;
}

/** Best effort: a failed delete leaves an orphaned object, never a broken row. */
export async function smazKlice(klice: readonly string[]): Promise<void> {
  const nastaveni = ctiR2Nastaveni(prostredi());
  const cile = kliceSeSourozencem(klice);
  if (nastaveni === null || cile.length === 0) return;
  await Promise.all(
    cile.map((klic) => smazObjektR2(nastaveni, klic).catch(() => undefined)),
  );
}

/**
 * Attachments, polls and "hidden for me" marks have no foreign key to the
 * message (`druh` picks the table), so they go before the messages do.
 * Returns the storage keys to delete once the transaction commits.
 */
async function smazDoplnkyZprav(
  tx: Db,
  druh: DruhZpravaPrilohy,
  zpravaIds: SQLWrapper,
): Promise<string[]> {
  await tx.delete(ankety).where(and(eq(ankety.druh, druh), inArray(ankety.zpravaId, zpravaIds)));
  await tx
    .delete(skryteZpravy)
    .where(and(eq(skryteZpravy.druh, druh), inArray(skryteZpravy.zpravaId, zpravaIds)));
  const prilohy = await tx
    .delete(zpravaPrilohy)
    .where(and(eq(zpravaPrilohy.druh, druh), inArray(zpravaPrilohy.zpravaId, zpravaIds)))
    .returning({ klic: zpravaPrilohy.klic });
  return prilohy.map((priloha) => priloha.klic);
}

/**
 * Deletes a trip with everything that hangs on it. The database goes first:
 * if it fails, the photos still have their files. Null when the trip is gone.
 */
export async function smazVypravu(
  db: Db,
  expeditionId: string,
): Promise<{ vyprava: ExpeditionRow; klice: string[] } | null> {
  const nastaveni = ctiR2Nastaveni(prostredi());
  return await db.transaction(async (tx) => {
    const fotky = await tx
      .select({ url: photos.url })
      .from(photos)
      .where(eq(photos.expeditionId, expeditionId));
    const snimky = await tx
      .select({ url: expediceCestaSnimky.url })
      .from(expediceCestaSnimky)
      .where(eq(expediceCestaSnimky.expeditionId, expeditionId));
    const klice = await smazDoplnkyZprav(
      tx,
      "zprava",
      tx.select({ id: zpravy.id }).from(zpravy).where(eq(zpravy.expediceId, expeditionId)),
    );
    const [vyprava] = await tx.delete(expeditions).where(eq(expeditions.id, expeditionId)).returning();
    if (vyprava === undefined) return null;
    if (nastaveni !== null) {
      for (const { url } of [...fotky, ...snimky]) {
        const klic = klicZVerejneUrl(url, nastaveni.publicBaseUrl);
        if (klic !== null) klice.push(klic);
      }
    }
    return { vyprava, klice };
  });
}

/** Deletes a chat group with its messages. Null when the group is gone. */
export async function smazSkupinu(db: Db, skupinaId: string): Promise<{ klice: string[] } | null> {
  return await db.transaction(async (tx) => {
    const klice = await smazDoplnkyZprav(
      tx,
      "skupina",
      tx
        .select({ id: skupinaZpravy.id })
        .from(skupinaZpravy)
        .where(eq(skupinaZpravy.skupinaId, skupinaId)),
    );
    const smazane = await tx
      .delete(chatSkupiny)
      .where(eq(chatSkupiny.id, skupinaId))
      .returning({ id: chatSkupiny.id });
    return smazane.length === 0 ? null : { klice };
  });
}

/** Avatar object for an account that is about to be hard-deleted. */
export async function smazAvatarUctu(userId: string, avatarUrl: string | null): Promise<void> {
  if (avatarUrl === null || avatarUrl.length === 0) return;
  const nastaveni = ctiR2Nastaveni(prostredi());
  if (nastaveni === null) return;
  const klic = klicAvataruZVerejneUrl(avatarUrl, nastaveni.publicBaseUrl, userId);
  if (klic === null) return;
  await smazKlice([klic]);
}
