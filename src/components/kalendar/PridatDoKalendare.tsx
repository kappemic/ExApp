import { useState, type JSX } from "react";
import type { SouborKalendare } from "../../lib/kalendar-soubor";
import { stahniPresOdkaz } from "../../lib/stahni-fotku";
import Ikona from "../Ikona";

/** Stáhne událost jako .ics, telefon ji pak nabídne přidat do kalendáře. */
export default function PridatDoKalendare({
  vytvor,
  trida,
  tridaObalu = "flex flex-col gap-1.5",
  poznamka,
}: {
  vytvor: () => SouborKalendare;
  trida: string;
  tridaObalu?: string;
  /** Doplní potvrzení, třeba že se přidá celé opakování. */
  poznamka?: string;
}): JSX.Element {
  const [stav, setStav] = useState<"klid" | "hotovo" | "chyba">("klid");

  async function stahni(): Promise<void> {
    try {
      const soubor = vytvor();
      await stahniPresOdkaz(new Blob([soubor.obsah], { type: "text/calendar;charset=utf-8" }), soubor.nazev);
      setStav("hotovo");
    } catch {
      setStav("chyba");
    }
  }

  return (
    <div className={tridaObalu}>
      <button type="button" onClick={() => void stahni()} className={trida}>
        <Ikona nazev={stav === "hotovo" ? "check" : "calendar-plus"} className="size-4" />
        Přidat do kalendáře
      </button>
      <p
        role="status"
        className={`text-[12.5px] leading-[17px] empty:hidden min-[90rem]:text-[11.5px] min-[90rem]:leading-4 ${stav === "chyba" ? "font-semibold text-akcent" : "text-mech"}`}
      >
        {stav === "hotovo"
          ? `Soubor je stažený. Otevři ho a potvrď přidání.${poznamka === undefined ? "" : ` ${poznamka}`}`
          : stav === "chyba"
            ? "Soubor se nepodařilo stáhnout. Zkus to znovu."
            : ""}
      </p>
    </div>
  );
}
