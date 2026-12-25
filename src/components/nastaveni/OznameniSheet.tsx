import { useEffect, useState, type JSX } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useOznameniZarizeni } from "../../hooks/useOznameniZarizeni";
import { nactiVypnutaOznameni, ulozVolbuOznameni } from "../../lib/volby-oznameni";
import type { DruhOznameni } from "../../shared/api-typy/volby-oznameni";
import Prepinac from "../Prepinac";
import SpodniSheet, { PATICKA_SHEETU, TLACITKO_PATICKY_HLAVNI } from "../shell/SpodniSheet";

const DRUHY: ReadonlyArray<{ druh: DruhOznameni; nazev: string; jenSpravce?: true }> = [
  { druh: "noveVypravy", nazev: "Nové výpravy" },
  { druh: "zmenyVyprav", nazev: "Změny a připomínky výprav" },
  { druh: "schuzky", nazev: "Schůzky" },
  { druh: "zminky", nazev: "Zmínky v chatu" },
  { druh: "soukrome", nazev: "Soukromé zprávy" },
  { druh: "prihlasky", nazev: "Přihlášky na moje výpravy", jenSpravce: true },
];

const RADEK = "flex min-h-[50px] items-center gap-2.5 border-t border-linka px-5 text-sm min-[90rem]:min-h-[46px] min-[90rem]:px-[22px]";

/** Oznámení do telefonu: zařízení a pod ním, co má chodit. Přepínače se ukládají hned. */
function VyberOznameni({ onZavrit }: { onZavrit: () => void }): JSX.Element {
  const { muzeSpravovatVypravy } = useAuth();
  const zarizeni = useOznameniZarizeni();
  const [vypnute, setVypnute] = useState<readonly DruhOznameni[] | null>(null);
  const [uklada, setUklada] = useState<ReadonlySet<DruhOznameni>>(new Set());
  const [chyba, setChyba] = useState<string | null>(null);

  useEffect(() => {
    let zije = true;
    void nactiVypnutaOznameni().then((vysledek) => {
      if (!zije) return;
      if (vysledek.ok) setVypnute(vysledek.data);
      else setChyba(vysledek.chyba);
    });
    return () => {
      zije = false;
    };
  }, []);

  /** Mění jen svůj druh, rychlé klepání na víc přepínačů se nepřebije. */
  function nastav(druh: DruhOznameni, zapnuto: boolean): void {
    setVypnute((pred) => (pred === null ? pred : [...pred.filter((d) => d !== druh), ...(zapnuto ? [] : [druh])]));
  }

  async function prepni(druh: DruhOznameni, zapnuto: boolean): Promise<void> {
    setChyba(null);
    nastav(druh, zapnuto);
    setUklada((pred) => new Set(pred).add(druh));
    const vysledek = await ulozVolbuOznameni(druh, zapnuto);
    setUklada((pred) => new Set([...pred].filter((d) => d !== druh)));
    if (vysledek.ok) return;
    nastav(druh, !zapnuto);
    setChyba(vysledek.chyba);
  }

  return (
    <>
      <div className="-mx-5 min-[90rem]:-mx-[22px]">
        <div className={`${RADEK} bg-zahlavi`}>
          <span className="min-w-0 flex-1 font-semibold text-inkoust">Na tomhle zařízení</span>
          <Prepinac
            zapnuto={zarizeni.zapnuto}
            disabled={zarizeni.bezi}
            onZmena={() => void zarizeni.prepnout()}
            popisek="Oznámení na tomhle zařízení"
          />
        </div>
        {zarizeni.hlaska !== null ? (
          <p role="status" className="border-t border-linka px-5 py-2.5 text-[12.5px] leading-snug text-mech min-[90rem]:px-[22px]">
            {zarizeni.hlaska}
          </p>
        ) : null}
        {vypnute !== null ? (
          <ul className="m-0 list-none p-0">
            {DRUHY.filter((polozka) => polozka.jenSpravce !== true || muzeSpravovatVypravy).map(({ druh, nazev }) => (
              <li key={druh} className={RADEK}>
                <span className="min-w-0 flex-1 font-medium text-inkoust">{nazev}</span>
                <Prepinac
                  zapnuto={!vypnute.includes(druh)}
                  disabled={uklada.has(druh)}
                  onZmena={(zapnuto) => void prepni(druh, zapnuto)}
                  popisek={nazev}
                />
              </li>
            ))}
          </ul>
        ) : chyba === null ? (
          <p className="border-t border-linka px-5 py-3 text-[13px] text-mech min-[90rem]:px-[22px]">Načítám…</p>
        ) : null}
        {chyba !== null ? (
          <p role="alert" className="border-t border-linka px-5 py-2.5 text-[13px] font-semibold text-red-800 min-[90rem]:px-[22px]">
            {chyba}
          </p>
        ) : null}
      </div>
      <div className={PATICKA_SHEETU}>
        <button type="button" onClick={onZavrit} className={TLACITKO_PATICKY_HLAVNI}>
          Hotovo
        </button>
      </div>
    </>
  );
}

/** Okno s výběrem oznámení, otevírá se z Více, z profilu a z nabídky účtu. */
export default function OznameniSheet({ otevreno, onZavrit }: { otevreno: boolean; onZavrit: () => void }): JSX.Element {
  return (
    <SpodniSheet otevreno={otevreno} titulek="Moje oznámení" sirka={420} onZavrit={onZavrit}>
      <VyberOznameni onZavrit={onZavrit} />
    </SpodniSheet>
  );
}
