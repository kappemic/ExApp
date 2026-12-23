import { useEffect, useRef, useState, type JSX } from "react";
import { ANKETA, overAnketu, TRVANI_ANKETY, type NovaAnketa } from "../../shared/api-typy/anketa";
import Ikona from "../Ikona";
import Prepinac from "../Prepinac";
import SpodniSheet from "../shell/SpodniSheet";

const POLE =
  "h-11 w-full min-w-0 rounded-xl border border-pole bg-povrch px-3 text-base text-inkoust placeholder:text-ink-4 focus:outline-none focus-visible:border-smrk min-[90rem]:text-[13px]";
const POPISEK = "text-[13px] font-semibold text-mech";

interface Moznost {
  id: number;
  text: string;
}

const PRAZDNE: readonly Moznost[] = [
  { id: 1, text: "" },
  { id: 2, text: "" },
];

/** New poll: question, options, one or more answers and how long it runs. */
export default function AnketaSheet({
  otevreno,
  onZavrit,
  onOdeslat,
}: {
  otevreno: boolean;
  onZavrit: () => void;
  /** Resolves to a Czech error message, or null when the poll was sent. */
  onOdeslat: (otazka: string, anketa: NovaAnketa) => Promise<string | null>;
}): JSX.Element {
  const [otazka, setOtazka] = useState("");
  const [moznosti, setMoznosti] = useState<readonly Moznost[]>(PRAZDNE);
  const [vicOdpovedi, setVicOdpovedi] = useState(false);
  const [trvani, setTrvani] = useState<number | null>(24);
  const [posila, setPosila] = useState(false);
  const [chyba, setChyba] = useState<string | null>(null);
  const dalsiId = useRef(3);
  /** Option to focus once it is on screen. */
  const zaostritId = useRef<number | null>(null);

  useEffect(() => {
    if (zaostritId.current === null) return;
    document.getElementById(`anketa-moznost-${zaostritId.current}`)?.focus();
    zaostritId.current = null;
  }, [moznosti]);

  // A message about a missing question or option is stale after the next change.
  useEffect(() => setChyba(null), [otazka, moznosti]);

  function pridej(): void {
    if (moznosti.length >= ANKETA.moznostiMax) return;
    const id = dalsiId.current;
    dalsiId.current += 1;
    zaostritId.current = id;
    setMoznosti([...moznosti, { id, text: "" }]);
  }

  async function odesli(): Promise<void> {
    if (posila) return;
    const overeni = overAnketu(otazka, {
      moznosti: moznosti.map((moznost) => moznost.text),
      vicOdpovedi,
      trvaniHodin: trvani,
    });
    if (!overeni.ok) {
      setChyba(overeni.chyba);
      return;
    }
    setPosila(true);
    setChyba(null);
    const vysledek = await onOdeslat(otazka.trim(), overeni.data);
    setPosila(false);
    if (vysledek !== null) {
      setChyba(vysledek);
      return;
    }
    setOtazka("");
    setMoznosti(PRAZDNE);
    setVicOdpovedi(false);
    setTrvani(24);
    onZavrit();
  }

  return (
    <SpodniSheet otevreno={otevreno} titulek="Nová anketa" sirka={440} nadDialogem onZavrit={onZavrit}>
      <div className="posuvnik -mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-1 pb-1 min-[90rem]:pb-5">
        <label className="flex flex-col gap-1.5">
          <span className={POPISEK}>Otázka</span>
          <input
            type="text"
            value={otazka}
            maxLength={ANKETA.otazkaMaxDelka}
            autoComplete="off"
            placeholder="Na co se chceš zeptat?"
            onChange={(udalost) => setOtazka(udalost.target.value)}
            className={POLE}
          />
        </label>

        <div role="group" aria-label="Možnosti" className="flex flex-col gap-1.5">
          <span aria-hidden="true" className={POPISEK}>
            Možnosti
          </span>
          {moznosti.map((moznost, index) => (
            <div key={moznost.id} className="flex items-center gap-1">
              <input
                id={`anketa-moznost-${moznost.id}`}
                type="text"
                value={moznost.text}
                maxLength={ANKETA.moznostMaxDelka}
                autoComplete="off"
                enterKeyHint="next"
                aria-label={`Možnost ${index + 1}`}
                placeholder={`Možnost ${index + 1}`}
                onChange={(udalost) =>
                  setMoznosti(
                    moznosti.map((polozka) => (polozka.id === moznost.id ? { ...polozka, text: udalost.target.value } : polozka)),
                  )
                }
                onKeyDown={(udalost) => {
                  if (udalost.key !== "Enter" || udalost.nativeEvent.isComposing) return;
                  udalost.preventDefault();
                  const dalsi = moznosti[index + 1];
                  if (dalsi === undefined) pridej();
                  else document.getElementById(`anketa-moznost-${dalsi.id}`)?.focus();
                }}
                className={POLE}
              />
              {moznosti.length > ANKETA.moznostiMin ? (
                <button
                  type="button"
                  aria-label={`Odebrat možnost ${index + 1}`}
                  onClick={() => setMoznosti(moznosti.filter((polozka) => polozka.id !== moznost.id))}
                  className="bez-prejeti inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-mech hover:bg-povrch-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk [touch-action:manipulation]"
                >
                  <Ikona nazev="x" className="size-4" />
                </button>
              ) : null}
            </div>
          ))}
          {moznosti.length < ANKETA.moznostiMax ? (
            <button
              type="button"
              onClick={pridej}
              className="bez-prejeti inline-flex min-h-11 items-center gap-2 self-start rounded-xl px-1.5 text-[13.5px] font-semibold text-smrk focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk [touch-action:manipulation]"
            >
              <Ikona nazev="plus" className="size-4" />
              Přidat možnost
            </button>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 flex-col">
            <span className="text-[14px] font-semibold text-inkoust">Víc odpovědí</span>
            <span className="text-[12.5px] text-ink-3">
              {vicOdpovedi ? "Každý může vybrat víc možností." : "Každý vybere jen jednu možnost."}
            </span>
          </span>
          <Prepinac zapnuto={vicOdpovedi} onZmena={setVicOdpovedi} popisek="Víc odpovědí" />
        </div>

        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className={`${POPISEK} mb-1.5 p-0`}>Jak dlouho potrvá</legend>
          <div className="grid grid-cols-3 gap-2">
            {TRVANI_ANKETY.map((volba) => (
              <label
                key={volba.popisek}
                className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-2 text-center text-[13.5px] font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-smrk [touch-action:manipulation] min-[90rem]:text-[13px] ${
                  trvani === volba.hodin ? "border-smrk bg-smrk text-papir" : "border-linka bg-povrch text-inkoust"
                }`}
              >
                <input
                  type="radio"
                  name="anketa-trvani"
                  checked={trvani === volba.hodin}
                  onChange={() => setTrvani(volba.hodin)}
                  className="sr-only"
                />
                {volba.popisek}
              </label>
            ))}
          </div>
        </fieldset>

        {chyba !== null ? (
          <p role="alert" className="text-[13px] font-semibold text-akcent">
            {chyba}
          </p>
        ) : null}
        <button
          type="button"
          disabled={posila}
          onClick={() => void odesli()}
          className="nahled-press inline-flex min-h-12 w-full shrink-0 items-center justify-center rounded-xl bg-smrk px-4 text-[14px] font-semibold text-papir disabled:opacity-60 [touch-action:manipulation] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-smrk"
        >
          {posila ? "Posílám…" : "Poslat anketu"}
        </button>
      </div>
    </SpodniSheet>
  );
}
