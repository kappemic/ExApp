import { useId, useRef, useState, type FormEvent, type JSX } from "react";
import { nahrejSoubor, vytvorNavrh } from "../../lib/zpevnik-api";
import { parsujVlozeni } from "../../shared/zpevnik";
import Ikona, { type NazevIkony } from "../Ikona";
import { ZpetPocitac } from "../HlavickaZpet";
import { OBLAST_FORMULARE, POLE_FORMULARE, POPISEK_POLE } from "../formular-tridy";
import { RADA_CIPU, TLACITKO_PRIMARNI, TLACITKO_SEKUNDARNI, tridaCipu } from "../ovladani";
import {
  NADPIS_ODDILU_PANELU,
  OBSAH_PANELU,
  PATICKA_SHEETU,
  TLACITKO_PATICKY_HLAVNI,
  TLACITKO_PATICKY_ZRUSIT,
} from "../shell/SpodniSheet";
import { TeloPisnePohled } from "./TeloPisnePohled";

type ZalozkaNavrhu = "rucne" | "fotka" | "pdf";

/** Stejná slova jako filtr ve frontě návrhů („Ručně“, „Z fotky“). */
const ZALOZKY: readonly { id: ZalozkaNavrhu; nazev: string; ikona: NazevIkony }[] = [
  { id: "rucne", nazev: "Ručně", ikona: "pen-line" },
  { id: "fotka", nazev: "Z fotky", ikona: "image" },
  { id: "pdf", nazev: "Z PDF", ikona: "file-text" },
];

const NAPOVEDA_TEXTU = "Akordy piš na řádek nad slovy. Prázdný řádek oddělí sloku, refrén začni „R:“.";

/**
 * Návrh písně. Ručně volá `vytvorNavrh`, fotka a PDF jdou do importu.
 * Přepínač režimu je nahoře, takže se při přepnutí nic nad ním nehýbe.
 *
 * `stranka`: samostatná stránka /zpevnik/navrh. Na telefonu se lišta Zrušit / Odeslat
 * lepí nad spodní navigaci, na počítači je hlavička s odesláním vpravo a vedle
 * formuláře živý náhled písně. Bez `stranka` jde o obsah spodního panelu.
 */
export function NavrhPisneForm({
  onHotovo,
  onZavrit,
  stranka = false,
}: {
  onHotovo: () => void;
  onZavrit?: () => void;
  stranka?: boolean;
}): JSX.Element {
  const [zalozka, setZalozka] = useState<ZalozkaNavrhu>("rucne");
  const [nazev, setNazev] = useState("");
  const [autor, setAutor] = useState("");
  const [text, setText] = useState("");
  const [chyba, setChyba] = useState<string | null>(null);
  const [odesila, setOdesila] = useState(false);
  const souborVstup = useRef<HTMLInputElement>(null);
  const idFormulare = useId();
  const idNapovedy = useId();

  const rucne = zalozka === "rucne";
  const popisekOdeslani = rucne
    ? odesila
      ? "Posílám…"
      : "Odeslat návrh"
    : odesila
      ? "Nahrávám…"
      : zalozka === "fotka"
        ? "Vybrat fotku"
        : "Vybrat PDF";

  async function odeslat(udalost: FormEvent): Promise<void> {
    udalost.preventDefault();
    if (!rucne) {
      souborVstup.current?.click();
      return;
    }
    const vlozeni = parsujVlozeni(text);
    if (!vlozeni.ok) {
      setChyba("Napiš aspoň jeden řádek textu.");
      return;
    }
    setOdesila(true);
    setChyba(null);
    const vysledek = await vytvorNavrh(nazev, autor, vlozeni.telo);
    setOdesila(false);
    if (!vysledek.ok) {
      setChyba(vysledek.chyba);
      return;
    }
    onHotovo();
  }

  async function nahrej(soubor: File | undefined): Promise<void> {
    if (soubor === undefined) return;
    setOdesila(true);
    setChyba(null);
    const vysledek = await nahrejSoubor(soubor);
    setOdesila(false);
    if (!vysledek.ok) {
      setChyba(vysledek.chyba);
      return;
    }
    onHotovo();
  }

  const nahled = rucne ? parsujVlozeni(text) : null;

  const formular = (
    <form id={idFormulare} className={OBSAH_PANELU} onSubmit={(udalost) => void odeslat(udalost)}>
      <div className="flex flex-col gap-2">
        <p className={NADPIS_ODDILU_PANELU} id={`${idFormulare}-rezim`}>
          Jak zadat text
        </p>
        <div role="group" aria-labelledby={`${idFormulare}-rezim`} className={RADA_CIPU}>
          {ZALOZKY.map((polozka) => {
            const vybrana = zalozka === polozka.id;
            return (
              <button
                key={polozka.id}
                type="button"
                aria-pressed={vybrana}
                onClick={() => {
                  setZalozka(polozka.id);
                  setChyba(null);
                }}
                className={tridaCipu(vybrana)}
              >
                <Ikona nazev={polozka.ikona} className="size-[15px]" />
                {polozka.nazev}
              </button>
            );
          })}
        </div>
      </div>

      {rucne ? (
        <>
          <label className={`block ${POPISEK_POLE}`} htmlFor={`${idFormulare}-nazev`}>
            Název písně
            <input
              id={`${idFormulare}-nazev`}
              required
              value={nazev}
              onChange={(udalost) => setNazev(udalost.target.value)}
              className={`mt-1.5 font-normal ${POLE_FORMULARE}`}
            />
          </label>
          <label className={`block ${POPISEK_POLE}`} htmlFor={`${idFormulare}-autor`}>
            Autor
            <input
              id={`${idFormulare}-autor`}
              required
              value={autor}
              onChange={(udalost) => setAutor(udalost.target.value)}
              className={`mt-1.5 font-normal ${POLE_FORMULARE}`}
            />
          </label>
          <div>
            <label className={`block ${POPISEK_POLE}`} htmlFor={`${idFormulare}-text`}>
              Text a akordy
            </label>
            <span id={idNapovedy} className="mt-0.5 block text-[12.5px] font-normal leading-[17px] text-mech">
              {NAPOVEDA_TEXTU}
            </span>
            <textarea
              id={`${idFormulare}-text`}
              required
              rows={3}
              wrap="off"
              aria-describedby={idNapovedy}
              placeholder="Text a akordy…"
              value={text}
              onChange={(udalost) => setText(udalost.target.value)}
              className={`mt-2 block resize-none overflow-x-auto whitespace-pre ${
                stranka ? "min-h-[220px] min-[90rem]:min-h-[360px]" : "min-h-[88px]"
              } ${OBLAST_FORMULARE}`}
            />
          </div>
        </>
      ) : (
        <>
          <p className="flex gap-2.5 rounded-[10px] bg-povrch-2 p-[11px] text-[12.5px] leading-[17px] text-mech">
            <Ikona nazev={zalozka === "fotka" ? "image" : "file-text"} className="size-3.5 shrink-0 text-ink-3" />
            {zalozka === "fotka"
              ? "Fotka not nebo textu se pošle do stejného importu jako PDF."
              : "PDF se pošle do importu a ve frontě zůstane jako návrh."}
          </p>
          <input
            ref={souborVstup}
            type="file"
            accept={
              zalozka === "fotka"
                ? "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                : "application/pdf,.pdf"
            }
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            disabled={odesila}
            onChange={(udalost) => {
              const soubor = udalost.target.files?.[0];
              udalost.target.value = "";
              void nahrej(soubor);
            }}
          />
        </>
      )}

      {chyba !== null && (
        <p role="alert" className="text-[13px] font-semibold text-akcent">
          {chyba}
        </p>
      )}

      {stranka ? (
        <div className="sticky bottom-[calc(76px+env(safe-area-inset-bottom,0px))] z-10 -mx-5 flex gap-2.5 border-t border-linka bg-papir/95 px-5 py-3 backdrop-blur sm:-mx-6 sm:px-6 min-[90rem]:hidden">
          {onZavrit !== undefined && (
            <button type="button" disabled={odesila} onClick={onZavrit} className={`${TLACITKO_SEKUNDARNI} flex-1`}>
              Zrušit
            </button>
          )}
          <button type="submit" disabled={odesila} className={`${TLACITKO_PRIMARNI} flex-1`}>
            {popisekOdeslani}
          </button>
        </div>
      ) : (
        <div className={`${PATICKA_SHEETU} -mt-[18px] min-[90rem]:!mt-1.5`}>
          {onZavrit !== undefined && (
            <button type="button" disabled={odesila} onClick={onZavrit} className={TLACITKO_PATICKY_ZRUSIT}>
              Zrušit
            </button>
          )}
          <button type="submit" disabled={odesila} className={TLACITKO_PATICKY_HLAVNI}>
            {popisekOdeslani}
          </button>
        </div>
      )}
    </form>
  );

  if (!stranka) return formular;

  return (
    <>
      <div className="hidden min-[90rem]:block">
        <ZpetPocitac zpet="/zpevnik" popisek="Zpět do zpěvníku" />
        <div className="flex items-center justify-between gap-6">
          <h1 className="font-display text-[46px] font-bold leading-[45px] tracking-[-1.4px] text-inkoust">
            Návrh písně
          </h1>
          <div className="flex items-center gap-2.5">
            {onZavrit !== undefined && (
              <button type="button" disabled={odesila} onClick={onZavrit} className={TLACITKO_SEKUNDARNI}>
                Zrušit
              </button>
            )}
            <button type="submit" form={idFormulare} disabled={odesila} className={TLACITKO_PRIMARNI}>
              {popisekOdeslani}
            </button>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-10 min-[90rem]:mt-8 min-[90rem]:grid-cols-2">
        {formular}
        {rucne && (
          <section aria-label="Náhled písně" className="hidden min-w-0 min-[90rem]:block">
            <p className={NADPIS_ODDILU_PANELU}>Náhled</p>
            <div className="mt-2 min-h-[360px] rounded-2xl border border-linka bg-povrch p-6 shadow-karta">
              <p className="font-display text-[22px] font-bold leading-tight tracking-[-0.3px] text-inkoust">
                {nazev.trim().length > 0 ? nazev : "Název písně"}
              </p>
              <p className="mt-0.5 text-sm text-mech">{autor.trim().length > 0 ? autor : "Autor"}</p>
              <div className="mt-5">
                {nahled !== null && nahled.ok ? (
                  <TeloPisnePohled telo={nahled.telo} />
                ) : (
                  <p className="text-sm text-ink-3">Tady se ukáže text s akordy, jak ho uvidí ostatní.</p>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
