import { useEffect, useState, type JSX } from "react";
import { getKdoVidel } from "../../lib/diskuze-api";
import type { ApiZprava } from "../../shared/api-types";
import type { ClovekStavu, KdoVidelResponse } from "../../shared/api-typy/stav-zprav";
import AvatarKruh from "../AvatarKruh";
import Ikona from "../Ikona";
import SpodniSheet from "../shell/SpodniSheet";

function Seznam({ nadpis, lide, precteno }: { nadpis: string; lide: readonly ClovekStavu[]; precteno: boolean }): JSX.Element | null {
  if (lide.length === 0) return null;
  return (
    <section>
      <h3 className="flex items-center gap-1.5 font-sans text-[13px] font-semibold text-mech">
        <Ikona nazev="check-check" className={`size-4 ${precteno ? "text-okr" : "text-ink-3"}`} />
        {nadpis} ({lide.length})
      </h3>
      <ul className="m-0 mt-1 list-none p-0">
        {lide.map((clovek) => (
          <li key={clovek.id} className="flex min-h-11 items-center gap-2.5">
            <AvatarKruh jmeno={clovek.jmeno} url={clovek.avatarUrl} ton="barevny" velikost={32} />
            <span className="min-w-0 truncate text-[14px] font-medium text-inkoust">{clovek.jmeno}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Who has seen my message in a shared chat, and who has only received it. */
export default function VideliSheet({
  klic,
  zprava,
  onZavrit,
}: {
  klic: string;
  /** Null = closed. */
  zprava: ApiZprava | null;
  onZavrit: () => void;
}): JSX.Element {
  const [data, setData] = useState<KdoVidelResponse | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const id = zprava?.id ?? null;

  useEffect(() => {
    setData(null);
    setChyba(null);
    if (id === null) return;
    let zive = true;
    void getKdoVidel(klic, id).then((vysledek) => {
      if (!zive) return;
      if (vysledek.ok) setData(vysledek.data);
      else setChyba(vysledek.chyba);
    });
    return () => {
      zive = false;
    };
  }, [klic, id]);

  return (
    <SpodniSheet otevreno={zprava !== null} titulek="Kdo to viděl" sirka={420} onZavrit={onZavrit}>
      {chyba !== null ? (
        <p role="alert" className="py-4 text-center text-[13px] font-semibold text-akcent">
          {chyba}
        </p>
      ) : data === null ? (
        <p role="status" className="py-4 text-center text-[13px] text-ink-3">
          Načítám…
        </p>
      ) : data.videli.length + data.doruceno.length === 0 ? (
        <p role="status" className="py-4 text-center text-[13px] text-ink-3">
          Zpráva zatím nikomu nepřišla.
        </p>
      ) : (
        <div className="posuvnik flex max-h-[60dvh] flex-col gap-4 overflow-y-auto">
          <Seznam nadpis="Viděli" lide={data.videli} precteno />
          <Seznam nadpis="Přišlo, ale ještě neviděli" lide={data.doruceno} precteno={false} />
        </div>
      )}
    </SpodniSheet>
  );
}
