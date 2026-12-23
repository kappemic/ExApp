import type { JSX } from "react";
import { popisekStavu, type StavZpravy } from "../../shared/api-typy/stav-zprav";
import Ikona from "../Ikona";

/** One tick = sent, two = delivered, two coloured = read. Shared chats add the number of readers. */
export default function StavZpravyIkona({
  stav,
  sPoctem = false,
  naTmavem = false,
  className = "",
}: {
  stav: StavZpravy;
  sPoctem?: boolean;
  /** On the dark own bubble. */
  naTmavem?: boolean;
  className?: string;
}): JSX.Element {
  const precteno = stav.druh === "precteno";
  const popisek = popisekStavu(stav, sPoctem);
  const barva = naTmavem ? (precteno ? "text-[#f3c969]" : "text-[#d5dcc6]") : precteno ? "text-okr" : "text-ink-3";
  return (
    <span
      role="img"
      aria-label={popisek}
      title={popisek}
      className={`inline-flex shrink-0 items-center gap-0.5 text-[10.5px] font-semibold leading-none ${barva} ${className}`}
    >
      <Ikona nazev={stav.druh === "odeslano" ? "check" : "check-check"} className="size-[15px]" />
      {precteno && sPoctem ? stav.precetlo : null}
    </span>
  );
}
