import { useId, useState, type JSX } from "react";
import { POLE_FORMULARE, POPISEK_POLE } from "../formular-tridy";
import SpodniSheet, { PATICKA_SHEETU, TLACITKO_PATICKY_HLAVNI, TLACITKO_PATICKY_ZRUSIT } from "../shell/SpodniSheet";
import { useAuth } from "../../hooks/useAuth";
import { VALIDACE } from "../../shared/api-types";
import type { Expedition } from "../../lib/mock-expeditions";
import { formatRozsahData, jeBezOmezeni, volnaMista } from "../../lib/expedition-utils";
import { rozlozSraz } from "../../lib/sraz";
import { zobrazitUzavirkuPrihlaseni } from "../../lib/vyprava-uzavirka";

export default function PrihlaseniVypravaSheet({
  otevreno,
  expedice,
  odesilaSe,
  chyba,
  poradiNahradnika = null,
  onZavrit,
  onPotvrdit,
}: {
  otevreno: boolean;
  expedice: Expedition;
  odesilaSe: boolean;
  chyba: string | null;
  /** Plná výprava: kolikátý náhradník ze mě bude. Null = běžné přihlášení. */
  poradiNahradnika?: number | null;
  onZavrit: () => void;
  onPotvrdit: (vzkaz: string) => void;
}): JSX.Element {
  const popisId = useId();
  const { user } = useAuth();
  const [vzkaz, setVzkaz] = useState("");
  const organizator = expedice.organizatorId ?? null;
  // Vzkaz bez organizátora nebo sám sobě by nikdo nečetl.
  const seVzkazem = organizator !== null && organizator !== user?.id;
  const volna = volnaMista(expedice);
  const bezOmezeni = jeBezOmezeni(expedice);
  const sraz = rozlozSraz(expedice.sraz);
  const nahradnik = poradiNahradnika !== null;
  const radekSrazu = {
    popisek: "Sraz",
    hodnota: [sraz.misto, sraz.cas].filter((cast) => cast !== null && cast.length > 0).join(", "),
  };
  const radkyNahradnika = [radekSrazu, { popisek: "Pořadí", hodnota: `${poradiNahradnika ?? 1}. náhradník` }];
  const radkyPrihlaseni = [
    radekSrazu,
    {
      popisek: "Volná místa",
      hodnota: bezOmezeni ? "bez omezení" : volna > 0 ? `${volna} z ${expedice.kapacita.celkem}` : "žádná",
    },
    { popisek: "Uzávěrka", hodnota: zobrazitUzavirkuPrihlaseni(expedice.datum).toLocaleLowerCase("cs") },
  ];
  return (
    <SpodniSheet
      otevreno={otevreno}
      titulek={nahradnik ? "Výprava je plná" : "Přihlásit se na výpravu"}
      podtitul={
        <>
          {expedice.nazev} ·{" "}
          <time dateTime={expedice.datum}>{formatRozsahData(expedice.datum, expedice.datumDo)}</time>
        </>
      }
      sirka={480}
      onZavrit={onZavrit}
    >
      <dl className="flex flex-col gap-2.5 rounded-[14px] bg-papir p-3.5 min-[90rem]:gap-3.5 min-[90rem]:rounded-none min-[90rem]:bg-transparent min-[90rem]:p-0">
        {(nahradnik ? radkyNahradnika : radkyPrihlaseni).map((radek) => (
          <div
            key={radek.popisek}
            className="flex items-baseline justify-between gap-4 min-[90rem]:border-b min-[90rem]:border-linka min-[90rem]:pb-[9px]"
          >
            <dt className="shrink-0 text-[13px] text-ink-3 min-[90rem]:text-[11.5px]">{radek.popisek}</dt>
            <dd className="m-0 min-w-0 text-right text-[13.5px] font-semibold text-inkoust min-[90rem]:text-xs min-[90rem]:text-mech">
              {radek.hodnota}
            </dd>
          </div>
        ))}
      </dl>
      {nahradnik ? (
        <p className="mt-3.5 text-[13.5px] leading-[19px] text-mech">
          Až se uvolní místo, přihlásíme tě a pošleme oznámení.
        </p>
      ) : seVzkazem ? (
        <div className="mt-[18px] min-[90rem]:mt-3.5">
          <label htmlFor={`${popisId}-vzkaz`} className={`block ${POPISEK_POLE}`}>
            Vzkaz pro organizátora (nepovinný)
          </label>
          <textarea
            id={`${popisId}-vzkaz`}
            value={vzkaz}
            onChange={(e) => setVzkaz(e.target.value)}
            rows={2}
            maxLength={VALIDACE.vzkazMaxDelka}
            className={`mt-1.5 block resize-none py-3 min-[90rem]:mt-[5px] min-[90rem]:!h-16 min-[90rem]:py-2.5 min-[90rem]:!text-xs ${POLE_FORMULARE}`}
            placeholder="Např. pojedu z Brna a vezmu auto…"
          />
        </div>
      ) : null}
      {chyba !== null ? (
        <p role="alert" className="mt-3 text-[13px] font-semibold text-akcent">
          {chyba}
        </p>
      ) : null}
      <div className={PATICKA_SHEETU}>
        <button type="button" onClick={onZavrit} disabled={odesilaSe} className={TLACITKO_PATICKY_ZRUSIT}>
          Zrušit
        </button>
        <button type="button" onClick={() => onPotvrdit(seVzkazem && !nahradnik ? vzkaz : "")} disabled={odesilaSe} className={TLACITKO_PATICKY_HLAVNI}>
          {nahradnik ? (odesilaSe ? "Zapisuji…" : "Být náhradníkem") : odesilaSe ? "Přihlašuji…" : "Přihlásit se"}
        </button>
      </div>
    </SpodniSheet>
  );
}