/**
 * Live chat events over Server-Sent Events. An event carries only the
 * conversation key, never content: the client refetches through the normal
 * guarded routes. Private conversations go only to their two participants.
 * In-memory, so it covers one server instance; clients keep polling as backup.
 */
import type { Express, Request, Response } from "express";
import { ucastniciSoukromeho } from "../../src/shared/soukromy-klic";
import { ZIVE_UDALOSTI_PATH } from "../../src/shared/api-typy/zive";
import { vyzadujPrihlaseni, type AutentizovanyRequest } from "./auth";

interface Posluchac {
  userId: string;
  posli: (radky: string) => void;
  zavri: () => void;
}

const posluchaci = new Set<Posluchac>();
/** Open tabs per account; the oldest one is closed past this. */
export const MAX_SPOJENI_NA_UCET = 6;
const PING_MS = 25_000;

function rozesli(udalost: "zmena" | "stav", klic: string): void {
  const par = ucastniciSoukromeho(klic);
  const data = `event: ${udalost}\ndata: ${JSON.stringify({ klic })}\n\n`;
  for (const posluchac of posluchaci) {
    if (par !== null && !par.includes(posluchac.userId.toLowerCase())) continue;
    try {
      posluchac.posli(data);
    } catch {
      posluchac.zavri();
    }
  }
}

/** Tell open clients that a conversation changed (new or deleted message). */
export function oznamZmenuKonverzace(klic: string): void {
  rozesli("zmena", klic);
}

/**
 * Someone received or read the conversation. Separate from `zmena`: that one
 * makes clients refetch and mark as read, which would loop.
 */
export function oznamStavKonverzace(klic: string): void {
  rozesli("stav", klic);
}

export function pocetSpojeni(): number {
  return posluchaci.size;
}

export function registrujZiveUdalosti(app: Express): void {
  app.get(ZIVE_UDALOSTI_PATH, (req: Request, res: Response) => {
    void vyzadujPrihlaseni(req, res, () => {
      const userId = (req as AutentizovanyRequest).uzivatel.id;
      res.status(200);
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      // Proxies must not buffer the stream.
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();
      res.write("retry: 3000\n\n");

      let zavreno = false;
      const ping = setInterval(() => {
        // An error in a timer would take down the whole process.
        try {
          res.write(": ping\n\n");
        } catch {
          posluchac.zavri();
        }
      }, PING_MS);
      ping.unref();
      const posluchac: Posluchac = {
        userId,
        posli: (radky) => {
          res.write(radky);
        },
        zavri: () => {
          if (zavreno) return;
          zavreno = true;
          clearInterval(ping);
          posluchaci.delete(posluchac);
          res.end();
        },
      };

      const moje = [...posluchaci].filter((p) => p.userId === userId);
      if (moje.length >= MAX_SPOJENI_NA_UCET) moje[0]?.zavri();
      posluchaci.add(posluchac);
      req.on("close", () => posluchac.zavri());
    });
  });
}
