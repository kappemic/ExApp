import type { JSX } from "react";
import Ikona from "../Ikona";

/** Strip above the composer while replying to or editing a message. */
export default function PruhNadPolem({
  druh,
  autor,
  text,
  onZrusit,
}: {
  druh: "odpoved" | "uprava";
  autor: string;
  text: string;
  onZrusit: () => void;
}): JSX.Element {
  const cisty = text.replace(/\s+/g, " ").trim();
  return (
    <div className="nabeh-nahoru mb-2 flex min-w-0 items-center gap-2 rounded-xl border-l-[3px] border-smrk bg-povrch-2 py-1 pl-3 pr-1">
      <Ikona nazev={druh === "odpoved" ? "reply" : "pencil"} className="size-4 shrink-0 text-smrk" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[12px] font-semibold text-smrk">
          {druh === "odpoved" ? `Odpověď pro ${autor}` : "Úprava zprávy"}
        </span>
        <span className="truncate text-[12.5px] text-mech" style={{ overflowWrap: "anywhere" }}>
          {cisty.length > 0 ? cisty : "Příloha"}
        </span>
      </div>
      <button
        type="button"
        onClick={onZrusit}
        aria-label={druh === "odpoved" ? "Zrušit odpověď" : "Zrušit úpravu"}
        className="nahled-press inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-mech hover:bg-mlha hover:text-inkoust [touch-action:manipulation] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk min-[90rem]:size-9"
      >
        <Ikona nazev="x" className="size-4" />
      </button>
    </div>
  );
}
