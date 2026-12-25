import { useId, useState, type FormEvent, type JSX } from "react";
import HlavickaZpet, { ZpetPocitac } from "../components/HlavickaZpet";
import Ikona from "../components/Ikona";
import { OBLAST_FORMULARE, POLE_STRANKY, POPISEK_POLE } from "../components/formular-tridy";
import { TLACITKO_PRIMARNI } from "../components/ovladani";
import { useAuth } from "../hooks/useAuth";
import { posliOznameni } from "../lib/discord-api";
import { VALIDACE, VALIDACNI_ZPRAVY } from "../shared/api-types";

type Chyby = { nazev?: string; text?: string };

function zkontroluj(nazev: string, text: string): Chyby {
  const chyby: Chyby = {};
  const n = nazev.trim();
  if (n.length === 0) chyby.nazev = VALIDACNI_ZPRAVY.oznameniNazevPovinny;
  else if (n.length < VALIDACE.oznameniNazevMinDelka) chyby.nazev = VALIDACNI_ZPRAVY.oznameniNazevKratky;
  else if (n.length > VALIDACE.oznameniNazevMaxDelka) chyby.nazev = VALIDACNI_ZPRAVY.oznameniNazevDlouhy;
  const t = text.trim();
  if (t.length === 0) chyby.text = VALIDACNI_ZPRAVY.oznameniTextPovinny;
  else if (t.length > VALIDACE.oznameniTextMaxDelka) chyby.text = VALIDACNI_ZPRAVY.oznameniTextDlouhy;
  return chyby;
}

/** Ruční oznámení do klubového kanálu na Discordu, s náhledem zprávy. */
export default function OznameniPage(): JSX.Element {
  const { user, smiNastaveni } = useAuth();
  const zpet = smiNastaveni ? "/nastaveni" : "/vice";
  const zpetPopisek = smiNastaveni ? "Zpět na Nastavení" : "Zpět na Více";
  const zaklad = useId();
  const [nazev, setNazev] = useState("");
  const [text, setText] = useState("");
  const [chyby, setChyby] = useState<Chyby>({});
  const [odeslano, setOdeslano] = useState(false);
  const [posila, setPosila] = useState(false);
  const [hlaska, setHlaska] = useState<{ text: string; chyba: boolean } | null>(null);

  const autor = user === null ? "" : `${user.jmeno} ${user.prijmeni ?? ""}`.trim();

  function zmen(pole: keyof Chyby, hodnota: string): void {
    if (pole === "nazev") setNazev(hodnota);
    else setText(hodnota);
    setHlaska(null);
    if (odeslano) {
      setChyby(zkontroluj(pole === "nazev" ? hodnota : nazev, pole === "text" ? hodnota : text));
    }
  }

  function naOdeslat(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setOdeslano(true);
    const nove = zkontroluj(nazev, text);
    setChyby(nove);
    if (Object.keys(nove).length > 0 || posila) return;
    setPosila(true);
    setHlaska(null);
    void posliOznameni({ nazev: nazev.trim(), text: text.trim() }).then((vysledek) => {
      setPosila(false);
      if (!vysledek.ok) {
        if (vysledek.chybyPoli !== undefined) setChyby(vysledek.chybyPoli);
        setHlaska({ text: vysledek.chyba, chyba: true });
        return;
      }
      setNazev("");
      setText("");
      setOdeslano(false);
      setHlaska(
        vysledek.data.naDiscord === false
          ? { text: "Na Discord nic nešlo: oznámení jsou v Nastavení vypnutá, nebo chybí webhook.", chyba: true }
          : { text: "Oznámení odešlo na Discord.", chyba: false },
      );
    });
  }

  const nahledNazev = nazev.trim().length > 0 ? nazev.trim() : "Název oznámení";
  const nahledText = text.trim().length > 0 ? text.trim() : "Text, který uvidí celý klub.";

  return (
    <main className="mx-auto w-full max-w-[46rem] px-5 pb-6 pt-4 sm:px-6 sm:pt-8 min-[90rem]:max-w-none min-[90rem]:px-10 min-[90rem]:pb-14 min-[90rem]:pt-11">
      <HlavickaZpet zpet={zpet} zpetPopisek={zpetPopisek} titulek="Oznámení" className="mb-5 min-[90rem]:hidden" />
      <ZpetPocitac zpet={zpet} popisek={zpetPopisek} />
      <h1 className="hidden font-display text-[46px] font-bold leading-[45px] tracking-[-1.4px] text-inkoust min-[90rem]:mb-8 min-[90rem]:block">
        Oznámení
      </h1>

      <div className="flex flex-col gap-6 min-[90rem]:grid min-[90rem]:grid-cols-[minmax(0,1fr)_380px] min-[90rem]:items-start min-[90rem]:gap-7">
        <form
          noValidate
          onSubmit={naOdeslat}
          className="flex flex-col gap-5 min-[90rem]:rounded-2xl min-[90rem]:border min-[90rem]:border-linka min-[90rem]:bg-povrch min-[90rem]:p-5 min-[90rem]:shadow-denik"
        >
          <p className="text-[13px] text-mech">
            Zpráva půjde do klubového kanálu na Discordu. Hodí se na změnu schůzky, uzávěrku nebo cokoli, co má vědět celý klub.
          </p>
          <div>
            <label htmlFor={`${zaklad}-nazev`} className={`mb-1.5 block ${POPISEK_POLE}`}>
              Název <span aria-hidden="true">*</span>
            </label>
            <input
              id={`${zaklad}-nazev`}
              type="text"
              autoComplete="off"
              maxLength={VALIDACE.oznameniNazevMaxDelka}
              value={nazev}
              disabled={posila}
              onChange={(e) => zmen("nazev", e.target.value)}
              aria-invalid={chyby.nazev !== undefined}
              aria-describedby={chyby.nazev !== undefined ? `${zaklad}-nazev-chyba` : undefined}
              placeholder="Schůzka se přesouvá"
              className={`${POLE_STRANKY} ${chyby.nazev !== undefined ? "!border-red-800" : ""}`}
            />
            {chyby.nazev !== undefined ? (
              <p id={`${zaklad}-nazev-chyba`} role="alert" className="mt-1 text-sm font-semibold text-red-800">
                {chyby.nazev}
              </p>
            ) : null}
          </div>
          <div>
            <div className="mb-1.5 flex items-baseline justify-between">
              <label htmlFor={`${zaklad}-text`} className={`block ${POPISEK_POLE}`}>
                Text <span aria-hidden="true">*</span>
              </label>
              <span className="text-[11px] tabular-nums text-ink-3">
                {text.trim().length} / {VALIDACE.oznameniTextMaxDelka}
              </span>
            </div>
            <textarea
              id={`${zaklad}-text`}
              rows={6}
              maxLength={VALIDACE.oznameniTextMaxDelka}
              value={text}
              disabled={posila}
              onChange={(e) => zmen("text", e.target.value)}
              aria-invalid={chyby.text !== undefined}
              aria-describedby={chyby.text !== undefined ? `${zaklad}-text-chyba` : undefined}
              placeholder="Ve čtvrtek se nescházíme v klubovně, ale u Ládví v 16:00."
              className={`${OBLAST_FORMULARE} resize-y ${chyby.text !== undefined ? "!border-red-800" : ""}`}
            />
            {chyby.text !== undefined ? (
              <p id={`${zaklad}-text-chyba`} role="alert" className="mt-1 text-sm font-semibold text-red-800">
                {chyby.text}
              </p>
            ) : null}
          </div>
          {hlaska !== null ? (
            <p role={hlaska.chyba ? "alert" : "status"} className={`text-[13px] ${hlaska.chyba ? "font-semibold text-red-800" : "text-mech"}`}>
              {hlaska.text}
            </p>
          ) : null}
          <button type="submit" disabled={posila} className={`${TLACITKO_PRIMARNI} w-full min-[90rem]:w-fit`}>
            <Ikona nazev="send" className="size-4" />
            {posila ? "Posílám…" : "Poslat na Discord"}
          </button>
        </form>

        <section aria-labelledby={`${zaklad}-nahled`} className="flex flex-col gap-2.5">
          <h2 id={`${zaklad}-nahled`} className={POPISEK_POLE}>
            Náhled na Discordu
          </h2>
          <div className="rounded-2xl bg-[#313338] p-4 text-[14px] leading-snug text-[#dbdee1]">
            <div className="flex gap-3">
              <img src="/icons/icon-192.png" alt="" className="size-10 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[#f2f3f5]">
                  ExApp <span className="ml-1 rounded-[3px] bg-[#5865f2] px-1 align-middle text-[10px] font-semibold text-white">APP</span>
                </p>
                <div className="mt-1 rounded-[4px] border-l-4 border-[#3b82f6] bg-[#2b2d31] px-3 py-2.5">
                  <p className="break-words text-[12px] font-semibold text-[#f2f3f5]">Oznámení{autor.length > 0 ? ` · ${autor}` : ""}</p>
                  <p className="mt-1 break-words text-[16px] font-semibold text-[#f2f3f5]">{nahledNazev}</p>
                  <p className="mt-1 whitespace-pre-line break-words">{nahledText}</p>
                  <p className="mt-2 text-[12px] text-[#949ba4]">ExApp</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
