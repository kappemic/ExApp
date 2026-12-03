import type { JSX } from "react";
import SpodniSheet, { PATICKA_SHEETU, TLACITKO_PATICKY_SMAZAT, TLACITKO_PATICKY_ZRUSIT } from "../shell/SpodniSheet";

export type DruhSmazani = "uMe" | "uVsech";

/** Asks before a message disappears, for both "u mě" and "u všech". */
export default function PotvrditSmazaniSheet({
  otevreno,
  druh,
  pocet,
  nahled,
  mazeSe,
  chyba,
  onZavrit,
  onPotvrdit,
}: {
  otevreno: boolean;
  druh: DruhSmazani;
  pocet: number;
  /** Text of the message, shown shortened so people see what goes. */
  nahled: string;
  mazeSe: boolean;
  chyba: string | null;
  onZavrit: () => void;
  onPotvrdit: () => void;
}): JSX.Element {
  const vice = pocet > 1;
  const titulek =
    druh === "uVsech"
      ? vice
        ? "Smazat zprávy u všech?"
        : "Smazat zprávu u všech?"
      : vice
        ? "Smazat zprávy u tebe?"
        : "Smazat zprávu u tebe?";
  const popis =
    druh === "uVsech"
      ? `Ve vlákně místo ${vice ? "nich" : "ní"} zůstane „Zpráva byla smazána“. Vrátit to nejde.`
      : `${vice ? "Zprávy zmizí" : "Zpráva zmizí"} jen u tebe, ostatní ${vice ? "je" : "ji"} uvidí dál.`;
  const zkraceny = Array.from(nahled.replace(/\s+/g, " ").trim());
  const ukazka = zkraceny.length > 120 ? `${zkraceny.slice(0, 117).join("")}…` : zkraceny.join("");
  return (
    <SpodniSheet otevreno={otevreno} titulek={titulek} sirka={420} onZavrit={onZavrit}>
      <div className="flex flex-col gap-3.5">
        <p className="text-[13.5px] leading-5 text-mech min-[90rem]:text-[12.5px] min-[90rem]:leading-[18px]">{popis}</p>
        {ukazka.length > 0 ? (
          <blockquote
            className="min-w-0 rounded-xl border-l-[3px] border-pole bg-povrch-2 px-3 py-2 text-[13px] leading-5 text-inkoust"
            style={{ overflowWrap: "anywhere" }}
          >
            {ukazka}
          </blockquote>
        ) : null}
        {chyba !== null ? (
          <p role="alert" className="text-[13px] font-semibold text-akcent">
            {chyba}
          </p>
        ) : null}
      </div>
      <div className={PATICKA_SHEETU}>
        <button type="button" onClick={onZavrit} disabled={mazeSe} className={TLACITKO_PATICKY_ZRUSIT}>
          Zrušit
        </button>
        <button type="button" onClick={onPotvrdit} disabled={mazeSe} className={TLACITKO_PATICKY_SMAZAT}>
          {mazeSe ? "Mažu…" : druh === "uVsech" ? "Smazat u všech" : "Smazat u mě"}
        </button>
      </div>
    </SpodniSheet>
  );
}
