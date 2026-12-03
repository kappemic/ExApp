import { useId, useRef, useState, useEffect, type JSX } from "react";
import { DNY_V_TYDNU } from "./kalendar/DenKalendare";
import Ikona from "./Ikona";
import { TLACITKO_V_POLI } from "./formular-tridy";
import VyskakovaciPanel from "./VyskakovaciPanel";
import { mesicMrizkaSKontextem, nazevMesice } from "../lib/kalendar";
import { evropskeNaIso, isoNaEvropske, jeIsoDatum, maskaEvropskehoData } from "../lib/evropske-datum";
import { LET_NA_STRANCE, mesicMimoRozsah, nazevMesiceKratce, rokMimoRozsah, strankaLet } from "../lib/datum-vyber";

/** Dny, nebo výběr měsíce a roku po kliknutí na „Prosinec 2026“. */
type Rezim = "dny" | "mesice" | "roky";

const MESICE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

const SIPKA =
  "flex size-10 items-center justify-center rounded-lg text-inkoust hover:bg-povrch-2 disabled:opacity-30 min-[90rem]:size-7";

/** Buňka v mřížce měsíců a roků: vybraná, dnešní, nebo běžná. */
function tridaVolby(vybrano: boolean, aktualni: boolean): string {
  const zaklad =
    "flex h-11 items-center justify-center rounded-xl text-[13px] transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-30 min-[90rem]:h-9";
  if (vybrano) return `${zaklad} bg-smrk font-bold text-papir`;
  if (aktualni) return `${zaklad} bg-mlha font-bold text-smrk`;
  return `${zaklad} font-medium text-inkoust hover:bg-povrch-2`;
}

export interface DatumVstupProps {
  id: string;
  /** Stored value, `YYYY-MM-DD` or empty. */
  value: string;
  onChange: (iso: string) => void;
  disabled?: boolean;
  min?: string;
  max?: string;
  className?: string;
  /** Ikona v poli, v modálech je to šipka. */
  ikona?: "calendar" | "chevron-down";
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
}

function dnesYmd(): string {
  const ted = new Date();
  return `${ted.getFullYear()}-${String(ted.getMonth() + 1).padStart(2, "0")}-${String(ted.getDate()).padStart(2, "0")}`;
}

function mesicZIso(iso: string): { rok: number; mesic: number } {
  if (jeIsoDatum(iso)) {
    return { rok: Number(iso.slice(0, 4)), mesic: Number(iso.slice(5, 7)) };
  }
  const dnes = dnesYmd();
  return { rok: Number(dnes.slice(0, 4)), mesic: Number(dnes.slice(5, 7)) };
}

function posunMesic(rok: number, mesic: number, smer: -1 | 1): { rok: number; mesic: number } {
  const dalsi = new Date(rok, mesic - 1 + smer, 1);
  return { rok: dalsi.getFullYear(), mesic: dalsi.getMonth() + 1 };
}

/**
 * Date field shown as `dd.mm.rrrr`. The corner control opens a paper
 * calendar in the same palette as the page.
 */
export default function DatumVstup({
  id,
  value,
  onChange,
  disabled = false,
  min,
  max,
  className = "",
  ikona = "calendar",
  ariaInvalid = false,
  ariaDescribedBy,
}: DatumVstupProps): JSX.Element {
  const [text, setText] = useState<string>(() => isoNaEvropske(value));
  const [otevreno, setOtevreno] = useState(false);
  const [pohled, setPohled] = useState(() => mesicZIso(value));
  const [rezim, setRezim] = useState<Rezim>("dny");
  const kotvaRef = useRef<HTMLDivElement>(null);
  const fokusRef = useRef(false);
  const panelId = useId();
  const dnes = dnesYmd();

  useEffect(() => {
    if (fokusRef.current) return;
    setText(isoNaEvropske(value));
  }, [value]);

  function zmen(surove: string): void {
    const dalsi = maskaEvropskehoData(surove);
    setText(dalsi);
    if (dalsi.length === 0) {
      onChange("");
      return;
    }
    const iso = evropskeNaIso(dalsi);
    if (iso !== null) onChange(iso);
  }

  function otevri(): void {
    setPohled(mesicZIso(value.length > 0 ? value : dnes));
    setRezim("dny");
    setOtevreno(true);
  }

  const vybrany = jeIsoDatum(value) ? mesicZIso(value) : null;
  const dnesni = mesicZIso(dnes);
  const roky = strankaLet(pohled.rok);
  const prvniRok = roky[0] ?? pohled.rok;
  const posledniRok = roky[roky.length - 1] ?? pohled.rok;

  /** Šipky: v dnech po měsíci, v měsících po roce, v rocích po stránce. */
  function posun(smer: -1 | 1): void {
    if (rezim === "dny") setPohled((stav) => posunMesic(stav.rok, stav.mesic, smer));
    else if (rezim === "mesice") setPohled((stav) => ({ ...stav, rok: stav.rok + smer }));
    else setPohled((stav) => ({ ...stav, rok: stav.rok + smer * LET_NA_STRANCE }));
  }

  const popisSipky =
    rezim === "dny"
      ? { zpet: "Předchozí měsíc", dal: "Další měsíc" }
      : rezim === "mesice"
        ? { zpet: "Předchozí rok", dal: "Další rok" }
        : { zpet: "Předchozí roky", dal: "Další roky" };

  function mimoRozsah(den: string): boolean {
    if (min !== undefined && min.length > 0 && den < min) return true;
    if (max !== undefined && max.length > 0 && den > max) return true;
    return false;
  }

  const bunky = mesicMrizkaSKontextem(pohled.rok, pohled.mesic);

  return (
    <div ref={kotvaRef} className="relative">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="bday"
        lang="cs"
        placeholder="dd. mm. rrrr"
        value={text}
        disabled={disabled}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        onFocus={() => {
          fokusRef.current = true;
        }}
        onBlur={() => {
          fokusRef.current = false;
          setText(isoNaEvropske(value));
        }}
        onChange={(e) => zmen(e.target.value)}
        className={`${className} pr-12`}
      />
      <button
        type="button"
        aria-label="Otevřít kalendář"
        aria-expanded={otevreno}
        aria-controls={panelId}
        disabled={disabled}
        onClick={() => (otevreno ? setOtevreno(false) : otevri())}
        className={TLACITKO_V_POLI}
      >
        <Ikona nazev={ikona} className="size-4 min-[90rem]:size-3.5 min-[90rem]:text-ink-3" />
      </button>
      <VyskakovaciPanel
        otevreno={otevreno}
        kotva={kotvaRef}
        onZavrit={() => setOtevreno(false)}
        sirka={292}
        label="Kalendář"
        puvod="konec"
        vzhled="datum"
      >
        <div id={panelId} className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label={popisSipky.zpet}
              disabled={rezim === "roky" && rokMimoRozsah(prvniRok - 1, min, undefined)}
              onClick={() => posun(-1)}
              className={SIPKA}
            >
              <Ikona nazev="chevron-left" className="size-4" />
            </button>
            {rezim === "roky" ? (
              <p className="text-[15px] font-bold" aria-live="polite">
                {prvniRok}–{posledniRok}
              </p>
            ) : (
              <button
                type="button"
                aria-label={rezim === "dny" ? "Vybrat měsíc a rok" : "Vybrat rok"}
                aria-live="polite"
                onClick={() => setRezim(rezim === "dny" ? "mesice" : "roky")}
                className="nahled-press -my-1 inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-[15px] font-bold text-inkoust hover:bg-povrch-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-smrk min-[90rem]:min-h-8"
              >
                <span className="first-letter:uppercase">
                  {rezim === "dny" ? nazevMesice(pohled.rok, pohled.mesic) : pohled.rok}
                </span>
                <Ikona nazev="chevron-down" className="size-3.5 text-ink-3" />
              </button>
            )}
            <button
              type="button"
              aria-label={popisSipky.dal}
              disabled={rezim === "roky" && rokMimoRozsah(posledniRok + 1, undefined, max)}
              onClick={() => posun(1)}
              className={SIPKA}
            >
              <Ikona nazev="chevron-right" className="size-4" />
            </button>
          </div>
          {rezim === "mesice" ? (
            <div role="group" aria-label={`Měsíce roku ${String(pohled.rok)}`} className="grid grid-cols-3 gap-1.5">
              {MESICE.map((mesic) => (
                <button
                  key={mesic}
                  type="button"
                  disabled={mesicMimoRozsah(pohled.rok, mesic, min, max)}
                  aria-pressed={vybrany?.rok === pohled.rok && vybrany.mesic === mesic}
                  onClick={() => {
                    setPohled((stav) => ({ ...stav, mesic }));
                    setRezim("dny");
                  }}
                  className={tridaVolby(
                    vybrany?.rok === pohled.rok && vybrany.mesic === mesic,
                    dnesni.rok === pohled.rok && dnesni.mesic === mesic,
                  )}
                >
                  {nazevMesiceKratce(mesic)}
                </button>
              ))}
            </div>
          ) : null}
          {rezim === "roky" ? (
            <div role="group" aria-label="Roky" className="grid grid-cols-3 gap-1.5">
              {roky.map((rok) => (
                <button
                  key={rok}
                  type="button"
                  disabled={rokMimoRozsah(rok, min, max)}
                  aria-pressed={vybrany?.rok === rok}
                  onClick={() => {
                    setPohled((stav) => ({ ...stav, rok }));
                    setRezim("mesice");
                  }}
                  className={tridaVolby(vybrany?.rok === rok, dnesni.rok === rok)}
                >
                  {rok}
                </button>
              ))}
            </div>
          ) : null}
          {rezim === "dny" ? (
          <>
          <div aria-hidden="true" className="grid grid-cols-7 gap-0.5 text-center">
            {DNY_V_TYDNU.map((den) => (
              <span key={den} className="text-[10px] font-bold uppercase tracking-[0.6px] text-ink-3">{den}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-x-0.5 gap-y-1 min-[90rem]:gap-y-0.5">
            {bunky.map((bunka) => {
              const vybrano = bunka.ymd === value;
              const jeDnes = bunka.ymd === dnes;
              const zakazano = mimoRozsah(bunka.ymd);
              const cislo = Number(bunka.ymd.slice(8, 10));
              // Návrh nechává dny před prvním v měsíci prázdné.
              if (bunka.mimoMesic && cislo > 20) return <span key={bunka.ymd} aria-hidden="true" />;
              return (
                <button
                  key={bunka.ymd}
                  type="button"
                  disabled={zakazano}
                  aria-pressed={vybrano}
                  aria-current={jeDnes && !vybrano ? "date" : undefined}
                  onClick={() => {
                    onChange(bunka.ymd);
                    setOtevreno(false);
                  }}
                  className={`flex size-9 items-center justify-center justify-self-center rounded-full text-[12.5px] transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-30 min-[90rem]:size-[34px] ${
                    vybrano
                      ? "bg-smrk font-bold text-papir"
                      : jeDnes
                        ? "bg-mlha font-bold text-smrk"
                        : bunka.mimoMesic
                          ? "font-medium text-[#c3c7b6] hover:bg-povrch-2"
                          : "font-medium text-inkoust hover:bg-povrch-2"
                  }`}
                >
                  {cislo}
                </button>
              );
            })}
          </div>
          </>
          ) : null}
          <div className="flex items-center justify-between px-0.5">
            <button
              type="button"
              onClick={() => {
                onChange(dnes);
                setOtevreno(false);
              }}
              className="nahled-press -ml-2 flex min-h-11 items-center rounded-lg px-2 text-[13px] font-semibold text-smrk hover:bg-mlha min-[90rem]:min-h-8"
            >
              Dnes
            </button>
            <button
              type="button"
              onClick={() => setOtevreno(false)}
              className="nahled-press -mr-2 flex min-h-11 items-center rounded-lg px-2 text-[13px] font-semibold text-smrk hover:bg-mlha min-[90rem]:min-h-8"
            >
              Hotovo
            </button>
          </div>
        </div>
      </VyskakovaciPanel>
    </div>
  );
}
