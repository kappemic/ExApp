import type { JSX } from "react";
import { Link } from "react-router-dom";
import type { ApiNahradnik } from "../../shared/api-types";
import AvatarKruh from "../AvatarKruh";
import Ikona from "../Ikona";

/** Moje místo v pořadníku. */
export function MojePoradi({ poradi, className = "" }: { poradi: number; className?: string }): JSX.Element {
  return (
    <div role="status" className={`flex items-center gap-3 rounded-xl bg-mlha px-3.5 py-3 text-smrk ${className}`}>
      <Ikona nazev="clock" className="size-[18px] shrink-0" />
      <p className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13.5px] font-semibold">Jsi {poradi}. náhradník</span>
        <span className="text-[12.5px] leading-[17px] text-mech">Až se uvolní místo, přihlásíme tě.</span>
      </p>
    </div>
  );
}

/** Pořadník pod seznamem přihlášených. S `odkazVsech` jen první tři. */
export function SeznamNahradniku({
  nahradnici,
  mojeId,
  odkazVsech,
}: {
  nahradnici: readonly ApiNahradnik[];
  mojeId: string | null;
  odkazVsech?: string;
}): JSX.Element | null {
  if (nahradnici.length === 0) return null;
  const videt = odkazVsech === undefined ? nahradnici : nahradnici.slice(0, 3);
  const zbyva = nahradnici.length - videt.length;
  return (
    <section aria-label="Náhradníci" className="overflow-hidden rounded-2xl border border-linka bg-povrch shadow-jemny">
      <h4 className="flex items-center justify-between gap-3 border-b border-linka px-3.5 py-2.5 font-sans text-[13px] font-semibold text-mech min-[90rem]:px-5">
        Náhradníci{" "}
        <span className="font-normal tabular-nums text-ink-3">{nahradnici.length}</span>
      </h4>
      <ol className="m-0 flex list-none flex-col p-0 py-1">
        {videt.map((clovek, index) => {
          const ja = clovek.userId === mojeId;
          return (
            <li key={clovek.userId} className="flex items-center gap-3 px-3.5 py-2 min-[90rem]:px-5">
              <span className="w-5 shrink-0 text-[13px] tabular-nums text-ink-3">{index + 1}.</span>
              <AvatarKruh jmeno={clovek.jmeno} url={clovek.avatarUrl} ton={ja ? "moje" : "cizi"} velikost={32} />
              <span className="min-w-0 truncate text-[14px] font-semibold text-inkoust">{clovek.jmeno}</span>
              {ja ? <span className="ml-auto shrink-0 text-[12.5px] text-ink-3">ty</span> : null}
            </li>
          );
        })}
      </ol>
      {zbyva > 0 && odkazVsech !== undefined ? (
        <Link
          to={odkazVsech}
          className="bez-prejeti flex min-h-11 items-center justify-between gap-1.5 border-t border-linka px-3.5 text-[13.5px] font-medium text-mech focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk min-[90rem]:px-5"
        >
          Zobrazit všechny
          <Ikona nazev="chevron-right" className="size-[18px]" />
        </Link>
      ) : null}
    </section>
  );
}
