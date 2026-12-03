/**
 * Device push state for the "Zapnout oznámení" button.
 * `zapnuto` comes from maAktivniOdber, which also re-saves the browser
 * subscription on the server, so the button never shows a stale "on".
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { maAktivniOdber, vypniOznameni, zapniOznameni } from "../lib/push-odber";

export interface OznameniZarizeni {
  zapnuto: boolean;
  bezi: boolean;
  hlaska: string | null;
  prepnout: () => Promise<void>;
}

export function useOznameniZarizeni(): OznameniZarizeni {
  const [zapnuto, setZapnuto] = useState(false);
  const [bezi, setBezi] = useState(false);
  const [hlaska, setHlaska] = useState<string | null>(null);
  const beziRef = useRef(false);

  useEffect(() => {
    let platne = true;
    void maAktivniOdber().then((aktivni) => {
      if (platne) setZapnuto(aktivni);
    });
    return () => {
      platne = false;
    };
  }, []);

  const prepnout = useCallback(async (): Promise<void> => {
    if (beziRef.current) return;
    beziRef.current = true;
    setBezi(true);
    setHlaska(null);
    const nove = !zapnuto;
    const vysledek = nove ? await zapniOznameni() : await vypniOznameni();
    beziRef.current = false;
    setBezi(false);
    if (!vysledek.ok) {
      setHlaska(vysledek.chyba);
      return;
    }
    setZapnuto(nove);
  }, [zapnuto]);

  return { zapnuto, bezi, hlaska, prepnout };
}
