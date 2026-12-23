import { useEffect, useState } from "react";
import { getStavKonverzace } from "../lib/diskuze-api";
import { poslouchejStav, tykaSeKonverzace } from "../lib/zive-udalosti";
import type { StavKonverzaceResponse } from "../shared/api-typy/stav-zprav";

/** Backup for a lost live event. */
const INTERVAL_MS = 30_000;
/** More people reading at once cost one request. */
const ODKLAD_MS = 300;

/** Who has received and read the conversation. Null until it loads: then no icons show. */
export function useStavKonverzace(klic: string, povoleno: boolean): StavKonverzaceResponse | null {
  const [nacteny, setNacteny] = useState<{ klic: string; stav: StavKonverzaceResponse } | null>(null);

  useEffect(() => {
    if (!povoleno) return;
    let zive = true;
    let odklad = 0;
    function nacti(): void {
      if (document.hidden) return;
      void getStavKonverzace(klic).then((vysledek) => {
        if (zive && vysledek.ok) setNacteny({ klic, stav: vysledek.data });
      });
    }
    nacti();
    const casovac = window.setInterval(nacti, INTERVAL_MS);
    const odhlas = poslouchejStav((udalost) => {
      if (!tykaSeKonverzace(udalost, klic)) return;
      window.clearTimeout(odklad);
      odklad = window.setTimeout(nacti, ODKLAD_MS);
    });
    document.addEventListener("visibilitychange", nacti);
    return () => {
      zive = false;
      window.clearInterval(casovac);
      window.clearTimeout(odklad);
      odhlas();
      document.removeEventListener("visibilitychange", nacti);
    };
  }, [klic, povoleno]);

  return nacteny !== null && nacteny.klic === klic ? nacteny.stav : null;
}
