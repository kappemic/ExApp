/**
 * Message menu actions for one thread (chat page and expedition discussion).
 * Owns the reply and edit targets, the delete confirmation and the forward
 * sheet. The thread component keeps its own list and fold-away motion and
 * passes them in.
 */
import { useCallback, useEffect, useState, type Dispatch, type JSX, type SetStateAction } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "./useAuth";
import type { ApiZprava, DruhZpravy } from "../shared/api-types";
import { jeAdminUcet, maVlastniZpravyBezLimitu } from "../shared/mazani-zprav";
import { zminkyNaJmena } from "../shared/zminky";
import { sMymHlasem } from "../shared/api-typy/anketa";
import { hlasujVAnkete, skrytZpravu, upravZpravu, type DiskuzeVysledek } from "../lib/diskuze-api";
import {
  akceProZpravu,
  nahradZpravy,
  naSmazanou,
  odkazNaSoukromyChat,
  textKeKopirovani,
  type AkceZpravy,
  type PolozkaAkce,
} from "../lib/zpravy-akce";
import PotvrditSmazaniSheet, { type DruhSmazani } from "../components/chat/PotvrditSmazaniSheet";
import PreposlatSheet from "../components/chat/PreposlatSheet";
import VideliSheet from "../components/chat/VideliSheet";

export interface MoznostiAkciZprav {
  druh: DruhZpravy;
  /** Conversation key; switching threads drops a pending reply or edit. */
  klicVlakna: string;
  zpravy: readonly ApiZprava[];
  setZpravy: Dispatch<SetStateAction<ApiZprava[]>>;
  currentUserId: string | null;
  smiPsat: boolean;
  jeSoukrome: boolean;
  /** Current time for the delete and edit window (refreshed by the thread). */
  tedMs: number;
  /** Delete for everyone on the server (one message). */
  smazUVsech: (id: string) => Promise<DiskuzeVysledek<unknown>>;
  /** Folds a message away for "Smazat u mě". */
  skryjLokalne: (id: string) => void;
  /** Brings a folded message back when hiding failed. */
  vratLokalne: (zprava: ApiZprava) => void;
  /** Drops any held copy so a refresh cannot bring the old version back. */
  zapomen?: (id: string) => void;
  /** Called after a change that the conversation list should reflect. */
  poZmene?: () => void;
  /** Puts text into the composer (edit mode) and focuses it. Null keeps what is written there. */
  doComposeru: (text: string | null) => void;
  /** Names for mentions in copied, forwarded and previewed text. */
  jmena?: Readonly<Record<string, string>>;
}

export interface AkceZprav {
  akceProRadek: (cile: readonly ApiZprava[]) => PolozkaAkce[];
  spust: (akce: AkceZpravy, cile: readonly ApiZprava[]) => void;
  odpoved: ApiZprava | null;
  zrusOdpoved: () => void;
  uprava: ApiZprava | null;
  zrusUpravu: () => void;
  /** Replaces my vote in a poll. Resolves to an error message or null. */
  hlasuj: (zprava: ApiZprava, moznosti: number[]) => Promise<string | null>;
  /** Saves the edited text. False keeps the composer in edit mode. */
  ulozUpravu: (text: string) => Promise<boolean>;
  /** Short status for screen readers ("Text zkopírován."). */
  hlaska: string | null;
  chyba: string | null;
  dialogy: JSX.Element;
}

export function useAkceZprav(moznosti: MoznostiAkciZprav): AkceZprav {
  const {
    druh,
    klicVlakna,
    zpravy,
    setZpravy,
    currentUserId,
    smiPsat,
    jeSoukrome,
    tedMs,
    smazUVsech,
    skryjLokalne,
    vratLokalne,
    zapomen,
    poZmene,
    doComposeru,
    jmena = {},
  } = moznosti;
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [odpoved, setOdpoved] = useState<ApiZprava | null>(null);
  const [uprava, setUprava] = useState<ApiZprava | null>(null);
  const [smazani, setSmazani] = useState<{ druh: DruhSmazani; cile: readonly ApiZprava[] } | null>(null);
  const [mazeSe, setMazeSe] = useState(false);
  const [chybaSmazani, setChybaSmazani] = useState<string | null>(null);
  const [preposlat, setPreposlat] = useState<readonly ApiZprava[] | null>(null);
  const [videli, setVideli] = useState<ApiZprava | null>(null);
  const [hlaska, setHlaska] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);

  useEffect(() => {
    setOdpoved(null);
    setUprava(null);
    setSmazani(null);
    setPreposlat(null);
    setVideli(null);
    setHlaska(null);
    setChyba(null);
  }, [klicVlakna]);

  const ucet = {
    funkce: user?.funkce ?? null,
    isAdmin,
    isSuperadmin: user?.isSuperadmin === true,
  };
  const jeAdmin = jeAdminUcet(ucet);
  const bezLimitu = maVlastniZpravyBezLimitu(ucet);

  const akceProRadek = useCallback(
    (cile: readonly ApiZprava[]): PolozkaAkce[] =>
      akceProZpravu(cile, {
        currentUserId,
        jeAdmin,
        bezLimitu,
        smiPsat,
        jeSoukrome,
        ted: new Date(tedMs),
      }),
    [currentUserId, jeAdmin, bezLimitu, smiPsat, jeSoukrome, tedMs],
  );

  function spust(akce: AkceZpravy, cile: readonly ApiZprava[]): void {
    const hlavni = cile[0];
    if (hlavni === undefined) return;
    setHlaska(null);
    setChyba(null);
    switch (akce) {
      case "odpovedet":
        setUprava(null);
        setOdpoved(hlavni);
        // A half-written message stays. Only the text of a cancelled edit goes away.
        doComposeru(uprava === null ? null : "");
        return;
      case "upravit":
        setOdpoved(null);
        setUprava(hlavni);
        doComposeru(hlavni.text);
        return;
      case "kopirovat": {
        const text = zminkyNaJmena(textKeKopirovani(cile), jmena);
        if (typeof navigator === "undefined" || navigator.clipboard === undefined) {
          setChyba("Kopírování tu prohlížeč nedovolí.");
          return;
        }
        void navigator.clipboard.writeText(text).then(
          () => setHlaska("Text zkopírován."),
          () => setChyba("Text se nepodařilo zkopírovat."),
        );
        return;
      }
      case "preposlat":
        setPreposlat(cile.map((zprava) => ({ ...zprava, text: zminkyNaJmena(zprava.text, jmena) })));
        return;
      case "videli":
        setVideli(cile[cile.length - 1] ?? hlavni);
        return;
      case "napsat": {
        const odkaz = odkazNaSoukromyChat(currentUserId, hlavni.autorId);
        if (odkaz !== null) navigate(odkaz);
        return;
      }
      case "smazatUMe":
        setChybaSmazani(null);
        setSmazani({ druh: "uMe", cile });
        return;
      case "smazatUVsech":
        setChybaSmazani(null);
        setSmazani({ druh: "uVsech", cile });
        return;
    }
  }

  async function potvrdSmazani(): Promise<void> {
    if (smazani === null || mazeSe) return;
    const { druh: jak, cile } = smazani;
    setMazeSe(true);
    setChybaSmazani(null);
    if (jak === "uMe") {
      // Folds away at once; the server call only makes it stick.
      setSmazani(null);
      for (const zprava of cile) skryjLokalne(zprava.id);
      const vysledky = await Promise.all(cile.map((zprava) => skrytZpravu(druh, zprava.id)));
      setMazeSe(false);
      const chybne = cile.filter((_, index) => !vysledky[index]?.ok);
      if (chybne.length > 0) {
        for (const zprava of chybne) vratLokalne(zprava);
        const prvni = vysledky.find((vysledek) => !vysledek.ok);
        setChyba(prvni !== undefined && !prvni.ok ? prvni.chyba : "Zprávu se nepodařilo skrýt.");
        return;
      }
      setHlaska(cile.length > 1 ? "Zprávy smazány u tebe." : "Zpráva smazána u tebe.");
      if (odpoved !== null && cile.some((zprava) => zprava.id === odpoved.id)) setOdpoved(null);
      poZmene?.();
      return;
    }
    const ids = new Set(cile.map((zprava) => zprava.id));
    for (const id of ids) zapomen?.(id);
    setZpravy((prev) => nahradZpravy(prev, ids, naSmazanou));
    const vysledky: DiskuzeVysledek<unknown>[] = [];
    for (const zprava of cile) vysledky.push(await smazUVsech(zprava.id));
    setMazeSe(false);
    const chybneId = new Set(cile.filter((_, index) => !vysledky[index]?.ok).map((zprava) => zprava.id));
    if (chybneId.size > 0) {
      const puvodni = new Map(cile.map((zprava) => [zprava.id, zprava]));
      setZpravy((prev) => nahradZpravy(prev, chybneId, (zprava) => puvodni.get(zprava.id) ?? zprava));
      const prvni = vysledky.find((vysledek) => !vysledek.ok);
      setChybaSmazani(prvni !== undefined && !prvni.ok ? prvni.chyba : "Zprávu se nepodařilo smazat.");
      return;
    }
    setSmazani(null);
    setHlaska(cile.length > 1 ? "Zprávy smazány u všech." : "Zpráva smazána u všech.");
    if (odpoved !== null && ids.has(odpoved.id)) setOdpoved(null);
    if (uprava !== null && ids.has(uprava.id)) {
      setUprava(null);
      doComposeru("");
    }
    poZmene?.();
  }

  async function ulozUpravu(text: string): Promise<boolean> {
    const cil = uprava;
    if (cil === null) return false;
    if (text.trim() === cil.text.trim()) {
      setUprava(null);
      return true;
    }
    setChyba(null);
    const vysledek = await upravZpravu(druh, cil.id, text);
    if (!vysledek.ok) {
      setChyba(vysledek.chyba);
      return false;
    }
    zapomen?.(cil.id);
    setZpravy((prev) =>
      nahradZpravy(prev, new Set([cil.id]), (zprava) => ({
        ...zprava,
        text: vysledek.data.text,
        upravenoAt: vysledek.data.upravenoAt,
      })),
    );
    setUprava(null);
    setHlaska("Zpráva upravena.");
    poZmene?.();
    return true;
  }

  async function hlasuj(zprava: ApiZprava, moznosti: number[]): Promise<string | null> {
    const puvodni = zprava.anketa ?? null;
    if (puvodni === null) return null;
    const nastav = (anketa: ApiZprava["anketa"]): void =>
      setZpravy((prev) => nahradZpravy(prev, new Set([zprava.id]), (polozka) => ({ ...polozka, anketa })));
    nastav(sMymHlasem(puvodni, moznosti));
    const vysledek = await hlasujVAnkete(druh, zprava.id, moznosti);
    nastav(vysledek.ok ? vysledek.data.anketa : puvodni);
    return vysledek.ok ? null : vysledek.chyba;
  }

  const zrusUpravu = useCallback(() => {
    setUprava(null);
    doComposeru("");
  }, [doComposeru]);

  const dialogy = (
    <>
      <PotvrditSmazaniSheet
        otevreno={smazani !== null}
        druh={smazani?.druh ?? "uMe"}
        pocet={smazani?.cile.length ?? 1}
        nahled={smazani === null ? "" : zminkyNaJmena(textKeKopirovani(smazani.cile), jmena)}
        mazeSe={mazeSe}
        chyba={chybaSmazani}
        onZavrit={() => {
          if (!mazeSe) setSmazani(null);
        }}
        onPotvrdit={() => void potvrdSmazani()}
      />
      <PreposlatSheet
        cile={preposlat}
        currentUserId={currentUserId}
        onZavrit={() => setPreposlat(null)}
        onHotovo={(nazev) => {
          setPreposlat(null);
          setHlaska(`Zpráva přeposlána do konverzace ${nazev}.`);
        }}
      />
      <VideliSheet klic={klicVlakna} zprava={videli} onZavrit={() => setVideli(null)} />
    </>
  );

  // Messages in the list may have changed under an open edit (deleted by someone else).
  const upravovana = uprava === null ? null : (zpravy.find((zprava) => zprava.id === uprava.id) ?? null);
  const platnaUprava = upravovana !== null && upravovana.smazana !== true ? uprava : null;

  return {
    akceProRadek,
    spust,
    odpoved,
    zrusOdpoved: () => setOdpoved(null),
    uprava: platnaUprava,
    zrusUpravu,
    ulozUpravu,
    hlasuj,
    hlaska,
    chyba,
    dialogy,
  };
}
