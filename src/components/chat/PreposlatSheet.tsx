import { useEffect, useState, type JSX } from "react";
import SpodniSheet from "../shell/SpodniSheet";
import Ikona from "../Ikona";
import { useAuth } from "../../hooks/useAuth";
import { getKonverzace } from "../../lib/diskuze-api";
import { getExpeditionsSync } from "../../lib/expeditions-api";
import { odesliDoKonverzace, prilohyJakoSoubory, textPreposlani } from "../../lib/zpravy-akce";
import type { ApiKonverzace, ApiZprava } from "../../shared/api-types";
import { vyberNazevKonverzace } from "./ConversationList";

interface CilPreposlani {
  konverzace: ApiKonverzace;
  nazev: string;
}

/** Threads this account may write to, named like the conversation list. */
function cileZKonverzaci(konverzace: readonly ApiKonverzace[], smiDulezite: boolean): CilPreposlani[] {
  const nazvy = new Map(getExpeditionsSync().data.map((vyprava) => [vyprava.id, vyprava.nazev]));
  return konverzace
    .filter((polozka) => {
      if (polozka.muzeCist === false) return false;
      if (polozka.channel === "skupina") return polozka.muzePsat === true;
      if (polozka.channel === "dulezite") return smiDulezite;
      return true;
    })
    .map((polozka) => ({
      konverzace: polozka,
      nazev: vyberNazevKonverzace(
        polozka,
        polozka.expeditionId === null ? null : (nazvy.get(polozka.expeditionId) ?? null),
      ),
    }));
}

/** Picks a conversation and sends a copy of the message there. */
export default function PreposlatSheet({
  cile,
  currentUserId,
  onZavrit,
  onHotovo,
}: {
  /** Messages to forward (a photo burst can be several). Null = closed. */
  cile: readonly ApiZprava[] | null;
  currentUserId: string | null;
  onZavrit: () => void;
  onHotovo: (nazev: string) => void;
}): JSX.Element {
  const { opravneni } = useAuth();
  const otevreno = cile !== null;
  const [seznam, setSeznam] = useState<CilPreposlani[] | null>(null);
  const [dotaz, setDotaz] = useState("");
  const [posilaKlic, setPosilaKlic] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);

  useEffect(() => {
    if (!otevreno) {
      setSeznam(null);
      setDotaz("");
      setChyba(null);
      setPosilaKlic(null);
      return;
    }
    let zive = true;
    void getKonverzace().then((vysledek) => {
      if (!zive) return;
      if (!vysledek.ok) {
        setSeznam([]);
        setChyba(vysledek.chyba);
        return;
      }
      setSeznam(cileZKonverzaci(vysledek.data.konverzace, opravneni.akceDulezite));
    });
    return () => {
      zive = false;
    };
  }, [otevreno, opravneni.akceDulezite]);

  async function posli(cil: CilPreposlani): Promise<void> {
    if (cile === null || posilaKlic !== null) return;
    const hlavni = cile[0];
    if (hlavni === undefined) return;
    setPosilaKlic(cil.konverzace.key);
    setChyba(null);
    const soubory = await prilohyJakoSoubory(cile);
    if (soubory === null) {
      setPosilaKlic(null);
      setChyba("Přílohy se nepodařilo stáhnout, zkus to znovu.");
      return;
    }
    const vysledek = await odesliDoKonverzace(cil.konverzace, currentUserId, textPreposlani(hlavni, cile), soubory);
    setPosilaKlic(null);
    if (!vysledek.ok) {
      setChyba(vysledek.chyba);
      return;
    }
    onHotovo(cil.nazev);
  }

  const hledany = dotaz.trim().toLocaleLowerCase("cs");
  const viditelne =
    seznam === null
      ? []
      : hledany.length === 0
        ? seznam
        : seznam.filter((cil) => cil.nazev.toLocaleLowerCase("cs").includes(hledany));

  return (
    <SpodniSheet otevreno={otevreno} titulek="Přeposlat zprávu" sirka={440} onZavrit={onZavrit}>
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Ikona
            nazev="search"
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3"
          />
          <input
            type="search"
            value={dotaz}
            onChange={(udalost) => setDotaz(udalost.target.value)}
            aria-label="Hledat konverzaci"
            placeholder="Hledat konverzaci"
            className="h-11 w-full rounded-xl border border-pole bg-povrch pl-10 pr-3 text-base text-inkoust placeholder:text-ink-4 focus:outline-none focus-visible:border-smrk"
          />
        </div>
        {chyba !== null ? (
          <p role="alert" className="text-[13px] font-semibold text-akcent">
            {chyba}
          </p>
        ) : null}
        {seznam === null ? (
          <p role="status" className="py-4 text-center text-[13px] text-ink-3">
            Načítám konverzace…
          </p>
        ) : viditelne.length === 0 ? (
          <p role="status" className="py-4 text-center text-[13px] text-ink-3">
            {hledany.length > 0 ? "Žádná konverzace neodpovídá." : "Není kam přeposílat."}
          </p>
        ) : (
          <ul className="m-0 flex max-h-[50vh] list-none flex-col gap-1 overflow-y-auto p-0 posuvnik">
            {viditelne.map((cil) => {
              const posila = posilaKlic === cil.konverzace.key;
              return (
                <li key={cil.konverzace.key}>
                  <button
                    type="button"
                    onClick={() => void posli(cil)}
                    disabled={posilaKlic !== null}
                    className="nahled-press flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-[14px] font-medium text-inkoust hover:bg-povrch-2 disabled:opacity-60 [touch-action:manipulation] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk min-[90rem]:text-[13px]"
                  >
                    <span className="min-w-0 truncate" title={cil.nazev}>
                      {cil.nazev}
                    </span>
                    <span className="shrink-0 text-[12px] font-semibold text-smrk">
                      {posila ? "Posílám…" : "Poslat"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SpodniSheet>
  );
}
