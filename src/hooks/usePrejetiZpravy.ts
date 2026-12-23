import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

/** Travel that triggers the action when the finger lifts. */
export const PRAH_PREJETI_PX = 56;
/** The row never moves further than this. */
export const MAX_PREJETI_PX = 80;
/** Until this travel it is not clear whether the finger scrolls or swipes. */
const ROZHODNUTI_PX = 10;
/** The system "back" gesture starts at the screen edge. */
const OKRAJ_PX = 24;
const NAVRAT_MS = 200;

/** Where the row sits under the finger: follows it to the threshold, then resists. */
export function posunPrejeti(dx: number): number {
  const delka = Math.abs(dx);
  const tlumena = delka <= PRAH_PREJETI_PX ? delka : PRAH_PREJETI_PX + (delka - PRAH_PREJETI_PX) * 0.3;
  return Math.sign(dx) * Math.min(tlumena, MAX_PREJETI_PX);
}

/** Null = still undecided, false = scrolling or a direction without an action. */
export function jePrejeti(dx: number, dy: number, smery: { doprava: boolean; doleva: boolean }): boolean | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < ROZHODNUTI_PX) return null;
  if (Math.abs(dx) <= Math.abs(dy) * 1.3) return false;
  return dx > 0 ? smery.doprava : smery.doleva;
}

interface Tah {
  id: number;
  x: number;
  y: number;
  dx: number;
  aktivni: boolean;
}

/**
 * Horizontal swipe on one message, touch only. The row moves through CSS
 * (`.prejeti` in nocturne.css), so dragging does not re-render the thread.
 */
export function usePrejetiZpravy({ doprava, doleva }: { doprava?: () => void; doleva?: () => void }): {
  onPointerDown: (udalost: PointerEvent<HTMLElement>) => void;
  onPointerMove: (udalost: PointerEvent<HTMLElement>) => void;
  onPointerUp: (udalost: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (udalost: PointerEvent<HTMLElement>) => void;
  onClickCapture: (udalost: MouseEvent<HTMLElement>) => void;
} {
  const tahRef = useRef<Tah | null>(null);
  const spolknoutKlik = useRef(false);
  const casovac = useRef(0);
  useEffect(() => () => window.clearTimeout(casovac.current), []);

  function vrat(prvek: HTMLElement): void {
    tahRef.current = null;
    prvek.dataset["prejeti"] = "vraci";
    prvek.style.setProperty("--posun", "0px");
    prvek.style.setProperty("--postup", "0");
    casovac.current = window.setTimeout(() => {
      delete prvek.dataset["prejeti"];
      delete prvek.dataset["smer"];
      prvek.style.removeProperty("--posun");
      prvek.style.removeProperty("--postup");
    }, NAVRAT_MS);
  }

  return {
    onPointerDown: (udalost) => {
      spolknoutKlik.current = false;
      if (!udalost.isPrimary || udalost.pointerType === "mouse") return;
      if (doprava === undefined && doleva === undefined) return;
      // The menu is a portal: its events come here too, although it lies elsewhere.
      if (!(udalost.target instanceof Node) || !udalost.currentTarget.contains(udalost.target)) return;
      if (udalost.clientX < OKRAJ_PX || udalost.clientX > window.innerWidth - OKRAJ_PX) return;
      tahRef.current = { id: udalost.pointerId, x: udalost.clientX, y: udalost.clientY, dx: 0, aktivni: false };
    },
    onPointerMove: (udalost) => {
      const tah = tahRef.current;
      if (tah === null || tah.id !== udalost.pointerId) return;
      const dx = udalost.clientX - tah.x;
      const prvek = udalost.currentTarget;
      if (!tah.aktivni) {
        const prejeti = jePrejeti(dx, udalost.clientY - tah.y, {
          doprava: doprava !== undefined,
          doleva: doleva !== undefined,
        });
        if (prejeti === null) return;
        if (!prejeti) {
          tahRef.current = null;
          return;
        }
        tah.aktivni = true;
        spolknoutKlik.current = true;
        window.clearTimeout(casovac.current);
        prvek.setPointerCapture(udalost.pointerId);
        prvek.dataset["prejeti"] = "tahne";
        prvek.dataset["smer"] = dx > 0 ? "doprava" : "doleva";
      }
      // Dragging back past the start must not reveal the other action.
      const vpravo = prvek.dataset["smer"] === "doprava";
      const platne = vpravo ? Math.max(dx, 0) : Math.min(dx, 0);
      const predtim = Math.abs(tah.dx) >= PRAH_PREJETI_PX;
      tah.dx = platne;
      if (!predtim && Math.abs(platne) >= PRAH_PREJETI_PX && "vibrate" in navigator) navigator.vibrate(8);
      prvek.style.setProperty("--posun", `${String(posunPrejeti(platne))}px`);
      prvek.style.setProperty("--postup", String(Math.min(Math.abs(platne) / PRAH_PREJETI_PX, 1)));
    },
    onPointerUp: (udalost) => {
      const tah = tahRef.current;
      if (tah === null || tah.id !== udalost.pointerId) return;
      tahRef.current = null;
      if (!tah.aktivni) return;
      vrat(udalost.currentTarget);
      if (Math.abs(tah.dx) < PRAH_PREJETI_PX) return;
      if (tah.dx > 0) doprava?.();
      else doleva?.();
    },
    onPointerCancel: (udalost) => {
      const tah = tahRef.current;
      tahRef.current = null;
      if (tah?.aktivni === true) vrat(udalost.currentTarget);
    },
    onClickCapture: (udalost) => {
      if (!spolknoutKlik.current) return;
      spolknoutKlik.current = false;
      udalost.preventDefault();
      udalost.stopPropagation();
    },
  };
}
