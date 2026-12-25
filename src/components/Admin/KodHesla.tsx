import { useEffect, useState, type JSX } from "react";
import { vytvorKodHesla } from "../../lib/admin-clenove";
import { zkopiruj } from "../../lib/schranka";
import { type VytvoritKodHeslaResponse } from "../../shared/api-types";
import Ikona from "../Ikona";

const TLACITKO =
  "nahled-press inline-flex h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 text-[13.5px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-smrk disabled:opacity-60 min-[90rem]:h-9 min-[90rem]:rounded-[9px] min-[90rem]:text-[12.5px]";
const POPIS = "text-[12.5px] leading-[17px] text-mech min-[90rem]:text-[11.5px] min-[90rem]:leading-4";

function hodina(iso: string): string {
  return new Date(iso).toLocaleTimeString("cs-CZ", { hour: "numeric", minute: "2-digit" });
}

/** Jednorázový kód pro člena, který zapomněl heslo. Ukáže se jen teď, server drží jen jeho otisk. */
export default function KodHesla({ clenId, disabled }: { clenId: string; disabled: boolean }): JSX.Element {
  const [kod, setKod] = useState<VytvoritKodHeslaResponse | null>(null);
  const [vytvari, setVytvari] = useState(false);
  const [zkopirovano, setZkopirovano] = useState(false);
  const [chyba, setChyba] = useState<string | null>(null);

  useEffect(() => {
    if (!zkopirovano) return;
    const casovac = window.setTimeout(() => setZkopirovano(false), 2000);
    return () => window.clearTimeout(casovac);
  }, [zkopirovano]);

  async function vytvor(): Promise<void> {
    if (vytvari) return;
    setVytvari(true);
    setChyba(null);
    const vysledek = await vytvorKodHesla(clenId);
    setVytvari(false);
    if (vysledek.ok) setKod(vysledek.data);
    else setChyba(vysledek.chyba);
  }

  async function kopiruj(text: string): Promise<void> {
    setChyba(null);
    if (await zkopiruj(text)) setZkopirovano(true);
    else setChyba("Kód se nepodařilo zkopírovat, opiš ho ručně.");
  }

  return (
    <div className="flex flex-col gap-3 rounded-[14px] bg-papir p-3 min-[90rem]:rounded-[10px] min-[90rem]:bg-povrch-2">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-sm font-semibold text-inkoust min-[90rem]:text-[13px]">Zapomenuté heslo</p>
          <p className={POPIS}>Kód na nastavení nového.</p>
        </div>
        {kod === null ? (
          <button
            type="button"
            disabled={disabled || vytvari}
            onClick={() => void vytvor()}
            className={`${TLACITKO} bg-mlha text-smrk hover:bg-linka`}
          >
            <Ikona nazev="key-round" className="size-[15px]" />
            {vytvari ? "Vytvářím…" : "Vytvořit kód"}
          </button>
        ) : null}
      </div>
      <div aria-live="polite" className="flex flex-col gap-3 empty:hidden">
        {kod !== null ? (
          <>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-mlha py-2.5 pl-3.5 pr-2.5 min-[90rem]:rounded-[10px]">
              <div className="flex min-w-0 flex-col gap-0.5">
                <p
                  className="select-all font-display text-[22px] font-bold leading-[26px] tracking-[1.6px] text-smrk"
                  aria-label={`Kód ${kod.kod}`}
                >
                  {kod.kod}
                </p>
                <p className="text-xs text-mech">Platí do {hodina(kod.expiresAt)} a jen jednou</p>
              </div>
              <button
                type="button"
                onClick={() => void kopiruj(kod.kod)}
                className={`${TLACITKO} bg-povrch text-smrk hover:bg-povrch-2`}
              >
                <Ikona nazev={zkopirovano ? "check" : "copy"} className="size-[15px]" />
                {zkopirovano ? "Zkopírováno" : "Kopírovat"}
              </button>
            </div>
            <p className={POPIS}>
              Pošli ho jen tomuhle členovi. Znovu se už neukáže.
            </p>
          </>
        ) : null}
        {chyba !== null ? (
          <p role="alert" className="text-[12.5px] font-semibold text-akcent">
            {chyba}
          </p>
        ) : null}
      </div>
    </div>
  );
}
