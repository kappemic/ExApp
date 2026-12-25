/**
 * Calls back once an element comes near the screen, so a long album does not
 * download photos nobody scrolled to. One observer serves the whole page.
 */

/** About two phone screens ahead, so tiles are ready before they scroll in. */
const PREDSTIH = "1200px";

const cekajici = new Map<Element, () => void>();
let hlidac: IntersectionObserver | null = null;

function odhlas(prvek: Element): void {
  if (!cekajici.delete(prvek)) return;
  hlidac?.unobserve(prvek);
}

function ziskejHlidac(): IntersectionObserver {
  hlidac ??= new IntersectionObserver(
    (zaznamy) => {
      for (const zaznam of zaznamy) {
        if (!zaznam.isIntersecting) continue;
        const akce = cekajici.get(zaznam.target);
        odhlas(zaznam.target);
        akce?.();
      }
    },
    { rootMargin: PREDSTIH },
  );
  return hlidac;
}

/** Runs `akce` at once when the browser cannot observe. Returns a cancel function. */
export function hlidejPriblizeni(prvek: Element | null, akce: () => void): () => void {
  if (prvek === null || typeof IntersectionObserver === "undefined") {
    akce();
    return () => undefined;
  }
  cekajici.set(prvek, akce);
  ziskejHlidac().observe(prvek);
  return () => odhlas(prvek);
}
