import Ikona from "../Ikona";
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type JSX, type KeyboardEvent, type ReactNode } from "react";
import { pridejPrilohy } from "../../lib/prilohy-zpravy";
import { prizpusobVyskuPole } from "../../lib/vyska-pole";
import { VALIDACE } from "../../shared/api-types";
import { castiPole, jmenaPodleId, nabidkyZminky, poleDoZpravy, rozpracovanaZminka, vlozZminku, zpravaDoPole, type NabidkaZminky } from "../../shared/zminky";
import { najdiOdkazy } from "../../shared/odkazy";
import { NahledPredOdeslanim } from "./NahledOdkazu";
import { TacekPriloh, TlacitkoPrilohy } from "./VyberPriloh";

export interface ComposerProps {
  /** Popisek nad polem (např. „Napsat do Generalu"). */
  popisek: string;
  /** Placeholder pro prázdné pole. */
  placeholder: string;
  /** Probíhá odesílání (disabled + „Posílám…"). */
  odesilaSe: boolean;
  /** Chyba odeslání pod formulářem (role=alert). */
  chyba: string | null;
  onOdeslat: (text: string, soubory: readonly File[]) => void;
  /** Testovací háček pro autofokus po přepnutí threadu. */
  autoFocus?: boolean;
  /**
   * Vrátí text a soubory do pole, když server odeslání odmítl. Úprava zprávy
   * tudy předvyplní text; `fokus` pak přesune kurzor do pole na konec.
   */
  /** `text: null` keeps the written text and only focuses the field. */
  navratTextu?: { token: number; text: string | null; soubory?: readonly File[]; fokus?: boolean } | null;
  /** Pruh nad polem: odpověď na zprávu nebo úprava. */
  nadPolem?: ReactNode;
  /** Opens the new poll form from the paperclip menu. */
  onAnketa?: () => void;
  /** Úprava zprávy: bez příloh, tlačítko ukládá. */
  rezimUpravy?: boolean;
  /** Global chats can mention a person or a role. */
  zminky?: boolean;
  clenove?: readonly { id: string; jmeno: string }[];
  /** Soubory přetažené do vlákna. */
  pretazene?: { token: number; soubory: readonly File[] } | null;
}

const MAX_DELKA: number = VALIDACE.zpravaTextMaxDelka;

/* ------------------------------------------------------------------ */
/* Pure pomocníci — export pro tests/chat-konverzace-step3.test.ts.     */
/* (Stejná pravidla jako DiskuzeBox: trim, 1–1000 znaků po graphemech.) */
/* ------------------------------------------------------------------ */

/** Zbývající znaky do limitu 1000 (může být záporné = přes limit). */
export function spocitejZbyvajiciZnakyComposeru(text: string): number {
  return MAX_DELKA - Array.from(text.trim()).length;
}

/**
 * Odeslat jde s textem (1–1000) nebo aspoň jedním souborem, mimo běh.
 * `pocetSouboru` je volitelný, aby starší volání bez příloh platila dál.
 */
export function muzeOdeslatComposer(
  text: string,
  odesilaSe: boolean,
  pocetSouboru = 0,
): boolean {
  if (odesilaSe) return false;
  const delka: number = Array.from(text.trim()).length;
  if (delka > MAX_DELKA) return false;
  if (pocetSouboru < 0 || pocetSouboru > VALIDACE.prilohyMaxPocet) return false;
  return delka >= 1 || pocetSouboru >= 1;
}

/**
 * Znovupoužitelný composer (Step 3).
 *
 * - Jeden řádek: textarea 16px (`text-base` — bez iOS zoomu), `enterkeyhint="send"`,
 *   tlačítko 44px+ vedle pole. Počítadlo `1000 − délka` jen když zbývá ≤ 80 znaků.
 * - Safe-area padding drží rodič (`KonverzaceDetail` / `DiskuzeBox`);
 *   composer sám je čistý formulář bez sticky/fixed (chat-scroll-fix:
 *   sticky `bottom-0` patří jen obálce uvnitř `data-vlakno-scroll`,
 *   nikdy ke stránce ani modalu — scroll detailu chatem nehýbe).
 * - Po úspěchu volající maže text přes `onOdeslat` → prázdný stav
 *   (composer text drží lokálně, rodič jen posílá).
 */
export default function Composer({
  popisek,
  placeholder,
  odesilaSe,
  chyba,
  onOdeslat,
  autoFocus = false,
  navratTextu = null,
  zminky = false,
  clenove = [],
  pretazene = null,
  nadPolem = null,
  rezimUpravy = false,
  onAnketa,
}: ComposerProps): JSX.Element {
  const [text, setText] = useState<string>("");
  const [caret, setCaret] = useState(0);
  const [otevreno, setOtevreno] = useState(false);
  const [vybrany, setVybrany] = useState(0);
  const [soubory, setSoubory] = useState<File[]>([]);
  const [chybaSouboru, setChybaSouboru] = useState<string | null>(null);
  const poleRef = useRef<HTMLTextAreaElement>(null);
  /** Podklad pod polem: stejný text neviditelně, zmínky s barevným pozadím. */
  const podkladRef = useRef<HTMLDivElement>(null);
  /** Jméno v poli → id účtu. V poli je „@Jan Novák“, odesílá se značka s id. */
  const vybraniRef = useRef<Map<string, string>>(new Map());
  const jmenaRef = useRef<Record<string, string>>({});
  jmenaRef.current = jmenaPodleId(clenove);
  const poleId: string = useId();
  const pocitadloId: string = useId();
  const rozepsane = zminky ? rozpracovanaZminka(text, caret) : null;
  const nabidky: NabidkaZminky[] =
    zminky && (otevreno || rozepsane !== null)
      ? nabidkyZminky(rozepsane?.dotaz ?? "", clenove)
      : [];

  useEffect(() => {
    if (navratTextu === null) return;
    if (navratTextu.text === null) {
      // At once: iOS opens the keyboard only within the touch itself. The menu
      // gives focus back to the message when it closes, hence the second try.
      const zaostri = (): void => poleRef.current?.focus({ preventScroll: true });
      zaostri();
      requestAnimationFrame(zaostri);
      return;
    }
    const doPole = zpravaDoPole(navratTextu.text, jmenaRef.current);
    vybraniRef.current = doPole.vybrane;
    setText(doPole.text);
    if (navratTextu.soubory !== undefined) setSoubory([...navratTextu.soubory]);
    if (navratTextu.fokus === true) {
      const delka = doPole.text.length;
      requestAnimationFrame(() => {
        poleRef.current?.focus();
        poleRef.current?.setSelectionRange(delka, delka);
      });
    }
  }, [navratTextu]);

  useLayoutEffect(() => {
    if (poleRef.current !== null) prizpusobVyskuPole(poleRef.current);
    srovnejPodklad();
  }, [text]);

  /** Podklad drží posun a šířku pole (posuvník ji zužuje). */
  function srovnejPodklad(): void {
    const pole = poleRef.current;
    const podklad = podkladRef.current;
    if (pole === null || podklad === null) return;
    podklad.style.width = `${pole.clientWidth}px`;
    podklad.scrollTop = pole.scrollTop;
  }

  // Otočení telefonu nebo změna okna přeskládá řádky.
  useEffect(() => {
    const naZmenu = (): void => {
      if (poleRef.current !== null) prizpusobVyskuPole(poleRef.current);
      srovnejPodklad();
    };
    window.addEventListener("resize", naZmenu);
    return () => window.removeEventListener("resize", naZmenu);
  }, []);

  const zprava: string = poleDoZpravy(text, vybraniRef.current, zminky ? clenove : []);
  const zbyva: number = spocitejZbyvajiciZnakyComposeru(zprava);
  const muze: boolean = rezimUpravy
    ? muzeOdeslatComposer(zprava, odesilaSe, 0) && Array.from(zprava.trim()).length >= 1
    : muzeOdeslatComposer(zprava, odesilaSe, soubory.length);

  function vloz(nabidka: NabidkaZminky): void {
    const pole = poleRef.current;
    const od = rozepsane?.od ?? caret;
    const jeOsoba = nabidka.token.startsWith("@user:");
    const vPoli = jeOsoba ? `@${nabidka.popisek}` : nabidka.token;
    if (jeOsoba) vybraniRef.current.set(nabidka.popisek, nabidka.token.slice("@user:".length));
    const dalsi = vlozZminku(text, od, caret, vPoli);
    setText(dalsi);
    setOtevreno(false);
    const novaPozice = od + vPoli.length + 1;
    setCaret(novaPozice);
    requestAnimationFrame(() => {
      pole?.focus();
      pole?.setSelectionRange(novaPozice, novaPozice);
    });
  }

  function naKlavesu(udalost: KeyboardEvent<HTMLTextAreaElement>): void {
    if (nabidky.length > 0 && (udalost.key === "ArrowDown" || udalost.key === "ArrowUp")) {
      udalost.preventDefault();
      setVybrany((pred) =>
        udalost.key === "ArrowDown" ? (pred + 1) % nabidky.length : (pred - 1 + nabidky.length) % nabidky.length,
      );
      return;
    }
    if (nabidky.length > 0 && udalost.key === "Escape") {
      udalost.preventDefault();
      setOtevreno(false);
      return;
    }
    if (nabidky.length > 0 && udalost.key === "Enter" && !udalost.shiftKey) {
      udalost.preventDefault();
      const nabidka = nabidky[vybrany] ?? nabidky[0];
      if (nabidka !== undefined) vloz(nabidka);
      return;
    }
    if (udalost.key !== "Enter" || udalost.shiftKey || udalost.nativeEvent.isComposing) return;
    udalost.preventDefault();
    if (!muze) return;
    udalost.currentTarget.form?.requestSubmit();
  }

  function naVyberSouboru(nove: File[]): void {
    const vysledek = pridejPrilohy(soubory, nove);
    setSoubory(vysledek.soubory);
    setChybaSouboru(vysledek.chyba);
  }

  const naVyberRef = useRef(naVyberSouboru);
  naVyberRef.current = naVyberSouboru;
  useEffect(() => {
    if (pretazene !== null) naVyberRef.current([...pretazene.soubory]);
  }, [pretazene]);

  function naOdebratSoubor(index: number): void {
    setSoubory((prev) => prev.filter((_, i) => i !== index));
    setChybaSouboru(null);
  }

  function naSubmit(udalost: FormEvent<HTMLFormElement>): void {
    udalost.preventDefault();
    if (!muze) return;
    const odeslane: File[] = rezimUpravy ? [] : soubory;
    onOdeslat(zprava.trim(), odeslane);
    setText("");
    vybraniRef.current = new Map();
    if (!rezimUpravy) setSoubory([]);
    setChybaSouboru(null);
  }

  // Náhled počká, až člověk odkaz dopíše.
  const [odkaz, setOdkaz] = useState<string | null>(null);
  const [zavrenyNahled, setZavrenyNahled] = useState<string | null>(null);
  useEffect(() => {
    const prvni = najdiOdkazy(text)[0] ?? null;
    if (prvni === null) {
      setOdkaz(null);
      return;
    }
    const casovac = window.setTimeout(() => setOdkaz(prvni), 400);
    return () => window.clearTimeout(casovac);
  }, [text]);

  const ukazPocitadlo: boolean = zbyva <= 80;

  return (
    <form
      onSubmit={naSubmit}
      aria-label={popisek}
      className="min-w-0"
    >
      <label htmlFor={poleId} className="sr-only">
        {popisek}
      </label>
      {nabidky.length > 0 && (
        <ul
          role="listbox"
          aria-label="Koho označit"
          className="nabeh-nahoru posuvnik mb-2 max-h-56 origin-bottom overflow-y-auto rounded-xl border border-linka bg-povrch p-1.5 shadow-modal"
        >
          {nabidky.map((nabidka, index) => (
            <li key={nabidka.token}>
              <button
                type="button"
                role="option"
                aria-selected={index === vybrany}
                onMouseDown={(udalost) => udalost.preventDefault()}
                onClick={() => vloz(nabidka)}
                className={`flex min-h-[44px] w-full items-center rounded-lg px-2.5 text-left text-[13.5px] font-medium [touch-action:manipulation] ${
                  index === vybrany ? "bg-mlha font-semibold text-smrk" : "text-inkoust hover:bg-povrch-2"
                }`}
              >
                {nabidka.popisek}
              </button>
            </li>
          ))}
        </ul>
      )}
      {odkaz !== null && odkaz !== zavrenyNahled ? (
        <NahledPredOdeslanim key={odkaz} url={odkaz} onZavrit={() => setZavrenyNahled(odkaz)} />
      ) : null}
      {nadPolem}
      {rezimUpravy ? null : <TacekPriloh soubory={soubory} disabled={odesilaSe} onOdebrat={naOdebratSoubor} />}
      <div className="flex min-w-0 items-end gap-1 rounded-3xl border border-linka bg-povrch py-[1px] pl-1 pr-1.5 transition-colors has-[textarea:focus]:border-pole motion-reduce:transition-none min-[90rem]:gap-2 min-[90rem]:rounded-none min-[90rem]:border-0 min-[90rem]:bg-transparent min-[90rem]:p-0">
        {rezimUpravy ? <span aria-hidden="true" className="w-2 shrink-0" /> : <TlacitkoPrilohy disabled={odesilaSe} onVyber={naVyberSouboru} onAnketa={onAnketa} />}
        <div className="relative flex min-w-0 flex-1 min-[90rem]:rounded-[10px] min-[90rem]:bg-povrch-2">
        {zminky ? (
          <div
            ref={podkladRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 overflow-hidden whitespace-pre-wrap break-words px-1.5 py-[11px] text-base leading-[22px] text-transparent min-[90rem]:inset-y-px min-[90rem]:left-px min-[90rem]:px-[13px] min-[90rem]:py-[9px] min-[90rem]:text-[13px] min-[90rem]:leading-5"
          >
            {castiPole(text, vybraniRef.current, clenove).map((cast, index) =>
              cast.zminka ? (
                // Stín místo odsazení: text se nesmí posunout proti poli.
                <span key={index} className="rounded-[5px] bg-okr-100 shadow-[0_0_0_2px_var(--color-okr-100)] [box-decoration-break:clone]">
                  {cast.text}
                </span>
              ) : (
                <span key={index}>{cast.text}</span>
              ),
            )}
            {"\u200b"}
          </div>
        ) : null}
        <textarea
          id={poleId}
          ref={poleRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            setVybrany(0);
            setOtevreno(false);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
          onKeyDown={naKlavesu}
          onScroll={srovnejPodklad}
          onPaste={(e) => {
            const vlozene = [...e.clipboardData.files];
            if (vlozene.length === 0 || rezimUpravy) return;
            e.preventDefault();
            naVyberSouboru(vlozene);
          }}
          rows={1}
          maxLength={MAX_DELKA + 50}
          placeholder={placeholder}
          autoComplete="off"
          enterKeyHint="send"
          autoFocus={autoFocus}
          aria-describedby={ukazPocitadlo ? pocitadloId : undefined}
          className="posuvnik relative block min-h-[44px] min-w-0 flex-1 resize-none overflow-y-hidden border-0 border-transparent bg-transparent px-1.5 py-[11px] text-base leading-[22px] text-inkoust caret-smrk placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:text-ink-4 min-[90rem]:border min-[90rem]:min-h-10 min-[90rem]:rounded-[10px] min-[90rem]:px-[13px] min-[90rem]:py-[9px] min-[90rem]:text-[13px] min-[90rem]:leading-5 min-[90rem]:placeholder:text-ink-3 focus:outline-none"
        />
        </div>
        <button
          type="submit"
          disabled={!muze}
          title={odesilaSe ? "Odesílání probíhá…" : rezimUpravy ? "Uložit úpravu" : "Poslat zprávu"}
          aria-label={odesilaSe ? "Odesílání probíhá…" : rezimUpravy ? "Uložit úpravu" : "Poslat zprávu"}
          className="nahled-press relative my-[4px] inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-smrk text-povrch before:absolute before:-inset-1 before:content-[''] transition-opacity min-[90rem]:my-0 min-[90rem]:size-10 min-[90rem]:bg-akcent [touch-action:manipulation] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Ikona nazev={rezimUpravy ? "check" : "arrow-up"} className="size-4" />
          <span className="sr-only">{odesilaSe ? "Posílám…" : "Poslat"}</span>
        </button>
      </div>
      {ukazPocitadlo && (
        <span
          id={pocitadloId}
          role="status"
          className={`mt-1 block min-w-0 truncate px-1 text-[12px] font-semibold ${
            zbyva < 0 ? "text-red-800" : "text-inkoust/60"
          }`}
          style={{ overflowWrap: "anywhere" }}
        >
          {zbyva < 0
            ? `O ${Math.abs(zbyva)} znaků přes limit`
            : `Zbývá ${zbyva} z ${MAX_DELKA}`}
        </span>
      )}
      {chybaSouboru !== null && (
        <p role="alert" className="mt-1 min-w-0 break-words px-1 text-[13px] font-semibold text-akcent">
          {chybaSouboru}
        </p>
      )}
      {chyba !== null && (
        <p role="alert" className="mt-1 min-w-0 break-words px-1 text-[13px] font-semibold text-akcent">
          {chyba}
        </p>
      )}
    </form>
  );
}
