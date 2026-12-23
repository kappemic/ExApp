import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type JSX } from "react";
import { ACCEPT_FOTEK, acceptPriloh, formatVelikostiPrilohy, jeFotkaKNahledu } from "../../lib/prilohy-zpravy";
import { jeAndroid } from "../../lib/stahni-fotku";
import Ikona from "../Ikona";
import SpodniSheet from "../shell/SpodniSheet";
import ZnackaSouboru from "./ZnackaSouboru";

const TLACITKO =
  "nahled-press relative inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] text-mech before:content-[''] hover:text-inkoust disabled:opacity-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk [touch-action:manipulation] min-[90rem]:size-10 min-[90rem]:bg-povrch-2 [&_svg]:size-[18px] min-[90rem]:[&_svg]:size-4";

const TLACITKO_TICHE =
  "bez-prejeti inline-flex h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 select-none items-center justify-center rounded-lg text-mech [-webkit-touch-callout:none] [touch-action:manipulation] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-smrk active:scale-[0.97] motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60 [@media(hover:hover)_and_(pointer:fine)]:hover:text-inkoust";

export interface TlacitkoPrilohyProps {
  disabled: boolean;
  onVyber: (soubory: File[]) => void;
  /** Adds "Anketa" to the menu, so the paperclip then opens the menu on every device. */
  onAnketa?: () => void;
  /** `tichy` drops the ink ring. Used by the expedition log. */
  vzhled?: "krouzek" | "tichy";
}

const POLOZKA_NABIDKY =
  "bez-prejeti flex min-h-[56px] w-full items-center gap-3 rounded-xl px-1.5 py-2 text-left text-[15px] font-semibold text-inkoust hover:bg-povrch-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk [touch-action:manipulation]";

/**
 * Paperclip. Opens the system picker; the parent validates before send.
 * Android first asks for the source, because its mixed picker has no gallery.
 * Where a poll can be sent, the menu opens everywhere.
 */
export function TlacitkoPrilohy({
  disabled,
  onVyber,
  onAnketa,
  vzhled = "krouzek",
}: TlacitkoPrilohyProps): JSX.Element {
  const vstupId: string = useId();
  const vstupRef = useRef<HTMLInputElement>(null);
  const galerieRef = useRef<HTMLInputElement>(null);
  const fotakRef = useRef<HTMLInputElement>(null);
  const [nabidka, setNabidka] = useState(false);
  const android = typeof navigator !== "undefined" && jeAndroid(navigator);
  const maNabidku = android || onAnketa !== undefined;

  /** The picker must open within the tap itself, so click before closing. */
  function otevri(vstup: HTMLInputElement | null): void {
    vstup?.click();
    setNabidka(false);
  }

  function naZmenu(udalost: ChangeEvent<HTMLInputElement>): void {
    const seznam: FileList | null = udalost.target.files;
    const soubory: File[] = seznam === null ? [] : Array.from(seznam);
    udalost.target.value = "";
    if (soubory.length === 0) return;
    onVyber(soubory);
  }

  return (
    <span className="relative shrink-0">
      <input
        id={vstupId}
        ref={vstupRef}
        type="file"
        multiple
        accept={acceptPriloh()}
        tabIndex={-1}
        className="sr-only"
        aria-hidden="true"
        disabled={disabled}
        onChange={naZmenu}
      />
      {android ? (
        <>
          <input ref={galerieRef} type="file" multiple accept={ACCEPT_FOTEK} tabIndex={-1} className="sr-only" aria-hidden="true" disabled={disabled} onChange={naZmenu} />
          <input ref={fotakRef} type="file" accept="image/*" capture="environment" tabIndex={-1} className="sr-only" aria-hidden="true" disabled={disabled} onChange={naZmenu} />
        </>
      ) : null}
      {maNabidku ? (
        <SpodniSheet otevreno={nabidka} titulek="Přiložit" nadDialogem onZavrit={() => setNabidka(false)}>
          <div className="flex flex-col min-[90rem]:pb-5">
            {android ? (
              <>
                <button type="button" className={POLOZKA_NABIDKY} onClick={() => otevri(galerieRef.current)}>
                  <Ikona nazev="images" className="size-5 text-mech" />
                  Fotky z galerie
                </button>
                <button type="button" className={POLOZKA_NABIDKY} onClick={() => otevri(fotakRef.current)}>
                  <Ikona nazev="camera" className="size-5 text-mech" />
                  Vyfotit
                </button>
              </>
            ) : null}
            <button type="button" className={POLOZKA_NABIDKY} onClick={() => otevri(vstupRef.current)}>
              <Ikona nazev={android ? "file-text" : "images"} className="size-5 text-mech" />
              {android ? "Soubor" : "Fotka nebo soubor"}
            </button>
            {onAnketa !== undefined ? (
              <button
                type="button"
                className={POLOZKA_NABIDKY}
                onClick={() => {
                  setNabidka(false);
                  onAnketa();
                }}
              >
                <Ikona nazev="chart-bar" className="size-5 text-mech" />
                Anketa
              </button>
            ) : null}
          </div>
        </SpodniSheet>
      ) : null}
      <button
        type="button"
        disabled={disabled}
        aria-label={onAnketa === undefined ? "Přiložit soubor" : "Přiložit soubor nebo anketu"}
        title={onAnketa === undefined ? "Přiložit soubor" : "Přiložit soubor nebo anketu"}
        aria-haspopup={maNabidku ? "dialog" : undefined}
        onClick={() => {
          if (maNabidku) setNabidka(true);
          else vstupRef.current?.click();
        }}
        className={vzhled === "tichy" ? TLACITKO_TICHE : TLACITKO}
      >
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M21.44 11.05l-8.49 8.49a6 6 0 01-8.49-8.49l8.49-8.48a4 4 0 015.65 5.65l-8.48 8.49a2 2 0 01-2.83-2.83l7.78-7.78" />
        </svg>
      </button>
    </span>
  );
}

export interface TacekPrilohProps {
  soubory: readonly File[];
  disabled: boolean;
  onOdebrat: (index: number) => void;
}

/** Vybrané přílohy nad polem zprávy: fotky jako náhledy, soubory jako karty. */
export function TacekPriloh({ soubory, disabled, onOdebrat }: TacekPrilohProps): JSX.Element | null {
  const nahledy = useMemo(
    () => soubory.map((soubor) => (jeFotkaKNahledu(soubor) ? URL.createObjectURL(soubor) : null)),
    [soubory],
  );
  useEffect(
    () => () => {
      for (const url of nahledy) if (url !== null) URL.revokeObjectURL(url);
    },
    [nahledy],
  );

  if (soubory.length === 0) return null;
  return (
    <ul
      aria-label="Přílohy k odeslání"
      className="nabeh-nahoru m-0 mb-2 flex min-w-0 list-none gap-2 overflow-x-auto p-0 pb-1 pr-1 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {soubory.map((soubor, index) => {
        const nazev: string = soubor.name.trim().length > 0 ? soubor.name : "soubor";
        const nahled = nahledy[index] ?? null;
        return (
          <li key={`${nazev}-${soubor.size}-${index}`} className="relative shrink-0">
            {nahled !== null ? (
              <img src={nahled} alt={nazev} title={nazev} className="block size-16 rounded-xl border border-linka bg-povrch-2 object-cover" />
            ) : (
              <span title={nazev} className="flex h-16 w-[200px] items-center gap-2.5 rounded-xl border border-linka bg-povrch p-2 pr-3">
                <ZnackaSouboru nazev={nazev} />
                <span className="flex min-w-0 flex-1 flex-col gap-px">
                  <span className="truncate text-[12.5px] font-semibold text-inkoust">{nazev}</span>
                  <span className="text-[11px] text-ink-3">{formatVelikostiPrilohy(soubor.size)}</span>
                </span>
              </span>
            )}
            <button
              type="button"
              disabled={disabled}
              aria-label={`Odebrat ${nazev}`}
              title={`Odebrat ${nazev}`}
              onClick={() => onOdebrat(index)}
              className="bez-prejeti absolute -right-1.5 -top-1.5 flex size-6 select-none items-center justify-center rounded-full border-2 border-povrch bg-inkoust text-povrch before:absolute before:-inset-2.5 before:content-[''] [touch-action:manipulation] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-smrk disabled:opacity-60"
            >
              <Ikona nazev="x" className="size-3" tloustka={3} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
