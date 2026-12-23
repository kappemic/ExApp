import { useEffect, useState, type JSX } from "react";
import { anketaSkoncila, poKlepnuti, type ApiAnketa } from "../../shared/api-typy/anketa";
import { formatKonecAnkety, popisekHlasujicich, popisekKdo } from "../../lib/anketa-popisky";
import AvatarKruh from "../AvatarKruh";
import Ikona from "../Ikona";
import SpodniSheet from "../shell/SpodniSheet";

/** Longest delay setTimeout can hold. */
const MAX_CASOVAC_MS = 2_147_000_000;

/** Options of a poll under its question. Tapping one votes, tapping it again takes the vote back. */
export default function AnketaZpravy({
  anketa,
  naTmavem,
  onHlas,
}: {
  anketa: ApiAnketa;
  /** On the dark own bubble. */
  naTmavem: boolean;
  /** Missing = the message is still being sent or the reader is signed out. Resolves to an error or null. */
  onHlas?: (moznosti: number[]) => Promise<string | null>;
}): JSX.Element {
  const [tedMs, setTedMs] = useState(() => Date.now());
  const [posila, setPosila] = useState(false);
  const [kdoOtevreno, setKdoOtevreno] = useState(false);
  const [chyba, setChyba] = useState<string | null>(null);
  const skoncila = anketaSkoncila(anketa, tedMs);

  useEffect(() => {
    if (anketa.konec === null) return;
    const zbyva = Date.parse(anketa.konec) - Date.now();
    if (zbyva <= 0 || zbyva > MAX_CASOVAC_MS) return;
    const casovac = window.setTimeout(() => setTedMs(Date.now()), zbyva + 50);
    return () => window.clearTimeout(casovac);
  }, [anketa.konec]);

  async function hlasuj(index: number): Promise<void> {
    if (onHlas === undefined || posila) return;
    setPosila(true);
    setChyba(null);
    setChyba(await onHlas(poKlepnuti(anketa, index)));
    setPosila(false);
  }

  const maJmena = anketa.moznosti.some((moznost) => moznost.kdo.length > 0);
  const konec = anketa.konec === null ? null : formatKonecAnkety(anketa.konec);
  const pokyn = skoncila
    ? `Anketa skončila ${konec ?? ""}`.trim()
    : `${anketa.vicOdpovedi ? "Víc odpovědí" : "Jedna odpověď"} · ${konec === null ? "bez konce" : `do ${konec}`}`;
  const tlumeny = naTmavem ? "text-[#d5dcc6]" : "text-ink-3";
  return (
    <div className="flex w-full min-w-0 flex-col">
      <p className={`text-[12px] leading-4 ${tlumeny}`}>{pokyn}</p>
      <div
        role="group"
        aria-label={anketa.vicOdpovedi ? "Anketa, můžeš vybrat víc možností" : "Anketa, vyber jednu možnost"}
        className="mt-3 flex flex-col gap-2"
      >
        {anketa.moznosti.map((moznost, index) => {
          const vybrana = anketa.moje.includes(index);
          const podil = anketa.hlasujicich === 0 ? 0 : Math.round((moznost.hlasu / anketa.hlasujicich) * 100);
          return (
            <button
              key={index}
              type="button"
              aria-pressed={vybrana}
              disabled={skoncila || onHlas === undefined}
              aria-label={`${moznost.text}, ${podil} %, hlasů: ${moznost.hlasu}${moznost.kdo.length > 0 ? `, ${popisekKdo(moznost.kdo.map((clovek) => clovek.jmeno))}` : ""}`}
              onClick={() => void hlasuj(index)}
              className={`bez-prejeti relative flex min-h-11 w-full min-w-0 items-center gap-2.5 overflow-hidden rounded-xl px-3 py-2.5 text-left text-[13.5px] leading-[18px] [touch-action:manipulation] focus-visible:outline-2 focus-visible:-outline-offset-2 min-[90rem]:min-h-9 min-[90rem]:py-2 min-[90rem]:text-[13px] ${
                naTmavem ? "bg-papir/10 text-papir focus-visible:outline-papir" : "bg-papir text-inkoust focus-visible:outline-smrk"
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute inset-y-0 left-0 transition-[width] duration-300 ease-out motion-reduce:transition-none ${naTmavem ? "bg-papir/20" : "bg-mlha"}`}
                style={{ width: `${podil}%` }}
              />
              <span
                aria-hidden="true"
                className={`relative flex size-[18px] shrink-0 items-center justify-center border-[1.5px] ${anketa.vicOdpovedi ? "rounded-[5px]" : "rounded-full"} ${
                  vybrana
                    ? naTmavem
                      ? "border-papir bg-papir text-smrk"
                      : "border-smrk bg-smrk text-papir"
                    : naTmavem
                      ? "border-papir/60"
                      : "border-pole"
                }`}
              >
                {vybrana ? <Ikona nazev="check" className="size-3" tloustka={3} /> : null}
              </span>
              <span className="relative flex min-w-0 flex-1 flex-col" style={{ overflowWrap: "anywhere" }}>
                <span className="font-medium">{moznost.text}</span>
                {moznost.kdo.length > 0 ? (
                  <span className={`mt-0.5 text-[12px] leading-4 ${naTmavem ? "text-papir" : "text-mech"}`}>
                    {popisekKdo(moznost.kdo.map((clovek) => clovek.jmeno))}
                  </span>
                ) : null}
              </span>
              <span className="relative shrink-0 text-[12px] font-semibold tabular-nums">{podil} %</span>
            </button>
          );
        })}
      </div>
      {maJmena ? (
        <>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setKdoOtevreno(true)}
            className={`bez-prejeti -mt-1 -mb-3 inline-flex min-h-11 items-center gap-0.5 self-start text-[12.5px] font-semibold [touch-action:manipulation] focus-visible:outline-2 focus-visible:-outline-offset-2 min-[90rem]:mt-1 min-[90rem]:-mb-1 min-[90rem]:min-h-8 ${
              naTmavem ? "text-papir focus-visible:outline-papir" : "text-smrk focus-visible:outline-smrk"
            }`}
          >
            {popisekHlasujicich(anketa.hlasujicich)}
            <Ikona nazev="chevron-right" className="size-3.5" />
          </button>
          {/* The sheet is a portal, but its React events would still reach the message: open its menu or swipe it. */}
          <div
            className="contents"
            onClick={(udalost) => udalost.stopPropagation()}
            onPointerDown={(udalost) => udalost.stopPropagation()}
          >
            <SpodniSheet otevreno={kdoOtevreno} titulek="Kdo hlasoval" sirka={420} onZavrit={() => setKdoOtevreno(false)}>
              <div className="posuvnik flex max-h-[60dvh] flex-col gap-4 overflow-y-auto min-[90rem]:pb-5">
                {anketa.moznosti.map((moznost, index) => (
                  <section key={index}>
                    <h3 className="font-sans text-[13px] font-semibold text-mech" style={{ overflowWrap: "anywhere" }}>
                      {moznost.text} ({moznost.hlasu})
                    </h3>
                    {moznost.kdo.length === 0 ? (
                      <p className="mt-1 text-[13px] text-ink-3">Nikdo</p>
                    ) : (
                      <ul className="m-0 mt-1 list-none p-0">
                        {moznost.kdo.map((clovek) => (
                          <li key={clovek.id} className="flex min-h-11 items-center gap-2.5">
                            <AvatarKruh jmeno={clovek.jmeno} url={clovek.avatarUrl} ton="barevny" velikost={32} />
                            <span className="min-w-0 truncate text-[14px] font-medium text-inkoust">{clovek.jmeno}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                ))}
              </div>
            </SpodniSheet>
          </div>
        </>
      ) : (
        <p className={`mt-2.5 text-[12.5px] leading-4 ${tlumeny}`}>{popisekHlasujicich(anketa.hlasujicich)}</p>
      )}
      {chyba !== null ? (
        <p role="alert" className={`mt-1.5 text-[12px] font-semibold ${naTmavem ? "text-papir" : "text-akcent"}`}>
          {chyba}
        </p>
      ) : null}
    </div>
  );
}
