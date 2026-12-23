/** Smaller height changes are browser bars, not a keyboard. */
const NEJMENSI_KLAVESNICE = 140;

/**
 * Whether the on-screen keyboard is open. Browsers do not say so, only the
 * visible height drops. It opens only while a text field has focus, but stays
 * open until the height comes back: focus is lost before the keyboard slides away.
 */
export function jeKlavesniceOtevrena(vstup: {
  vyska: number;
  /** Largest visible height seen at this width. */
  plnaVyska: number;
  pise: boolean;
  byla: boolean;
}): boolean {
  return (vstup.pise || vstup.byla) && vstup.plnaVyska - vstup.vyska >= NEJMENSI_KLAVESNICE;
}

const BEZ_KLAVESNICE = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

export function jeTextovePole(prvek: Element | null): boolean {
  if (prvek instanceof HTMLTextAreaElement) return true;
  if (prvek instanceof HTMLInputElement) return !BEZ_KLAVESNICE.has(prvek.type);
  return prvek instanceof HTMLElement && prvek.isContentEditable;
}
