import { useRef, useState, type JSX } from "react";
import type { ApiZprava } from "../../lib/diskuze-api";
import { zminkyNaJmena } from "../../shared/zminky";
import type { AkceZpravy, PolozkaAkce } from "../../lib/zpravy-akce";
import { najdiOdkazy } from "../../shared/odkazy";
import { useNahledOdkazu } from "../../lib/nahled-odkazu";
import { usePrejetiZpravy } from "../../hooks/usePrejetiZpravy";
import { formatCasBubliny, formatCasVlakna } from "../../lib/format-cas";
import AvatarKruh from "../AvatarKruh";
import Ikona from "../Ikona";
import NavigacniRozbalovak from "../Navbar/NavigacniRozbalovak";
import ZnackaOrganizatora from "../ZnackaOrganizatora";
import { TlacitkoProfilu } from "../clen/ClenProfil";
import AnketaZpravy from "./AnketaZpravy";
import NahledOdkazu from "./NahledOdkazu";
import PrilohyZpravy from "./PrilohyZpravy";
import TextZpravy from "./TextZpravy";
import StavZpravyIkona from "./StavZpravyIkona";
import { stavZpravy, type StavKonverzaceResponse } from "../../shared/api-typy/stav-zprav";

export interface ZpravaBublinaProps {
  zprava: ApiZprava;
  /** Zobrazované jméno autora (řeší i dlouhý nick / e-mail, viz break-ui). */
  autorPopisek: string;
  /** Author created this expedition. Off in general, private, and group chats. */
  jeOrganizator?: boolean;
  jeMoje: boolean;
  /** Bubble is folding away; the row stays mounted until the motion ends. */
  odchazi?: boolean;
  /** Items of the three-dot menu (reply, copy, delete…). Empty = no menu. */
  akce?: readonly PolozkaAkce[];
  onAkce?: (akce: AkceZpravy) => void;
  /** Vote in the poll of this message. Resolves to an error message or null. */
  onHlas?: (moznosti: number[]) => Promise<string | null>;
  /** Opens the chat lightroom on this image instead of a new tab. */
  onOtevriObrazek?: (prilohaId: string) => void;
  /**
   * Later image-only messages from the same short burst. Their photos
   * join this bubble's mosaic; the menu acts on the whole burst.
   */
  dalsiZpravy?: readonly ApiZprava[];
  /**
   * Hide the name row when the previous message is from the same author.
   * The name stays on the first message of a run.
   */
  skrytHlavicku?: boolean;
  /** The next message is from the same author, so the two bubbles join. */
  pokracuje?: boolean;
  /** Private chat: the header already says who it is, so no avatar or name. */
  bezAutora?: boolean;
  /** Space before a new author. Continuation rows stay tight. */
  odstup?: boolean;
  /**
 * `bublina` is the private and group chat. `zapis` is the expedition
 * thread: a full-width row. Actions sit in a hover menu.
   */
  podoba?: "bublina" | "zapis";
  /** Hledaný text se v bublině zvýrazní. */
  hledat?: string;
  /** Global chats render @tokens as labels. */
  ukazZminky?: boolean;
  jmena?: Readonly<Record<string, string>>;
  /** Marks of the others. Own messages then show sent, delivered or read. */
  stavKonverzace?: StavKonverzaceResponse | null;
  /** Shared chat: show how many people read the message. */
  pocetPrectenych?: boolean;
}

/**
 * Vytáhne iniciály z jména po grapheme clusterech (emoji-safe).
 * Bere první a poslední slovo, max 2 znaky. Fallback „?“ pro prázdné.
 * Zrcadleno v tests/diskuze-box.test.tsx (pure kopie).
 */
export function inicialyProJmeno(jmeno: string): string {
  const ciste: string = jmeno.trim();
  if (ciste.length === 0) return "?";
  const slova: string[] = ciste.split(/\s+/).filter((s) => s.length > 0);
  const vybrane: string[] =
    slova.length === 1 ? [slova[0]] : [slova[0], slova[slova.length - 1]];
  const prvniZnak = (slovo: string): string => {
    try {
      const segmenter = new Intl.Segmenter("cs", { granularity: "grapheme" });
      const prvni = segmenter.segment(slovo)[Symbol.iterator]().next();
      if (!prvni.done && typeof prvni.value.segment === "string") {
        return prvni.value.segment;
      }
    } catch {
      /* Intl.Segmenter není všude — fallback na první kódový bod níže. */
    }
    return Array.from(slovo)[0] ?? "?";
  };
  return vybrane
    .map((slovo) => prvniZnak(slovo).toUpperCase())
    .join("")
    .slice(0, 4);
}

/** Avatar u bubliny chatu: telefon barevný 32 px, počítač neutrální 26 px. */
function AvatarBubliny({ jmeno, url }: { jmeno: string; url: string | null | undefined }): JSX.Element {
  return (
    <>
      <span className="min-[90rem]:hidden">
        <AvatarKruh jmeno={jmeno} url={url} ton="barevny" velikost={32} />
      </span>
      <span className="hidden min-[90rem]:block">
        <AvatarKruh jmeno={jmeno} url={url} ton="cizi" velikost={26} />
      </span>
    </>
  );
}

/** Avatar v diskuzi výpravy: telefon barevný 32 px, počítač neutrální 30 px. */
function AvatarVlakna({ jmeno, url }: { jmeno: string; url: string | null | undefined }): JSX.Element {
  return (
    <>
      <span className="min-[90rem]:hidden">
        <AvatarKruh jmeno={jmeno} url={url} ton="barevny" velikost={32} />
      </span>
      <span className="hidden min-[90rem]:block">
        <AvatarKruh jmeno={jmeno} url={url} ton="cizi" velikost={30} />
      </span>
    </>
  );
}

/**
 * One thread row. `bublina` keeps the ink card (border-inkoust, bg-papir,
 * shadow-denik) for private and group chat. `zapis` is a full-width
 * expedition row: avatar, name and time, then the text. Hover reveals
 * a toolbar; the three-dot button opens the actions.
 * break-ui: avatar
 * shrink-0, text column min-w-0, overflow-wrap anywhere, actions shrink-0,
 * time. React escapes `{text}` — never inserted as HTML.
 */
/** Kolik odkazů z jedné zprávy dostane náhled. */
const MAX_NAHLEDU = 2;

/**
 * Jumps to a quoted message inside its own thread scroller and flashes it.
 * `scrollIntoView` would also move the outer page.
 */
function posunNaZpravu(id: string): void {
  const cil = document.getElementById(`zprava-${id}`);
  if (cil === null) return;
  const vlakno = cil.closest<HTMLElement>("[data-vlakno-scroll]");
  if (vlakno !== null) {
    const posun = cil.getBoundingClientRect().top - vlakno.getBoundingClientRect().top;
    const plynule = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    vlakno.scrollTo({
      top: vlakno.scrollTop + posun - vlakno.clientHeight / 3,
      behavior: plynule ? "smooth" : "auto",
    });
  }
  cil.classList.remove("zprava-zvyraznena");
  void cil.offsetWidth;
  cil.classList.add("zprava-zvyraznena");
  window.setTimeout(() => cil.classList.remove("zprava-zvyraznena"), 1600);
}

export default function ZpravaBublina({
  zprava,
  autorPopisek,
  jeOrganizator = false,
  jeMoje,
  odchazi = false,
  akce = [],
  onAkce,
  onHlas,
  onOtevriObrazek,
  dalsiZpravy = [],
  skrytHlavicku = false,
  odstup = false,
  pokracuje = false,
  bezAutora = false,
  podoba = "bublina",
  ukazZminky = false,
  jmena = {},
  hledat = "",
  stavKonverzace = null,
  pocetPrectenych = false,
}: ZpravaBublinaProps): JSX.Element {
  const zapis: boolean = podoba === "zapis";
  const cas: string =
    zapis && !skrytHlavicku ? formatCasVlakna(zprava.createdAt) : formatCasBubliny(zprava.createdAt);
  const jeOptimisticka: boolean = zprava.id.startsWith("optimistic-");
  const svetlyText: boolean = jeMoje && !zapis && zprava.smazana !== true;
  const celaDavka: readonly ApiZprava[] = [zprava, ...dalsiZpravy];
  const prilohyDavky = celaDavka.flatMap((polozka) =>
    polozka.prilohy.map((priloha) => ({
      priloha,
      optimisticka: polozka.id.startsWith("optimistic-") || priloha.id.startsWith("optimistic-"),
    })),
  );
  const jenFotky =
    celaDavka.every((polozka) => polozka.text.trim().length === 0) &&
    prilohyDavky.length > 0 &&
    prilohyDavky.every((polozka) => polozka.priloha.jeObrazek);
  const smazana: boolean = zprava.smazana === true;
  const posledniZDavky: ApiZprava = celaDavka[celaDavka.length - 1] ?? zprava;
  const stav =
    jeMoje && !smazana && stavKonverzace !== null && !posledniZDavky.id.startsWith("optimistic-")
      ? stavZpravy(posledniZDavky.createdAt, stavKonverzace)
      : null;
  const maMenu: boolean = akce.length > 0 && onAkce !== undefined && !jeOptimisticka;
  const odkazy = najdiOdkazy(zprava.text).slice(0, MAX_NAHLEDU);
  // Zpráva, která je jen odkaz s náhledem, ukáže rovnou kartu.
  const prvniNahled = useNahledOdkazu(odkazy[0] ?? null);
  const jenKarta =
    odkazy.length === 1 && prvniNahled !== null && prvniNahled !== undefined && /^\S+$/.test(zprava.text.trim());
  const sKartou = odkazy.length > 0 && prvniNahled !== null;
  const anketa = smazana ? null : (zprava.anketa ?? null);
  const siroka = !jenFotky && (sKartou || prilohyDavky.length > 0 || anketa !== null);
  const [menu, setMenu] = useState(false);
  /** The menu opens next to the message itself, from the dots or a tap. */
  const kotvaRef = useRef<HTMLDivElement>(null);
  const teckyRef = useRef<HTMLButtonElement>(null);
  // Swipes offer what the menu offers: right = reply, left = who has seen it.
  const spustAkci = (jaka: AkceZpravy): (() => void) | undefined =>
    maMenu && akce.some((polozka) => polozka.akce === jaka) ? () => onAkce?.(jaka) : undefined;
  const prejeti = usePrejetiZpravy({ doprava: spustAkci("odpovedet"), doleva: spustAkci("videli") });
  const znakyPrejeti = maMenu ? (
    <>
      <span aria-hidden="true" className="prejeti-znak prejeti-znak-odpoved">
        <Ikona nazev="reply" className="size-4" />
      </span>
      <span aria-hidden="true" className="prejeti-znak prejeti-znak-videli">
        <Ikona nazev="check-check" className="size-4" />
      </span>
    </>
  ) : null;
  const popisekZpravy: string = smazana
    ? "smazaná zpráva"
    : zprava.text.trim().length > 0
      ? Array.from(zminkyNaJmena(zprava.text, jmena).trim()).slice(0, 40).join("")
      : (zprava.prilohy[0]?.nazev ?? "fotky");

  const nabidka = maMenu ? (
    <NavigacniRozbalovak
      otevreno={menu}
      onZavrit={() => setMenu(false)}
      kotvaRef={kotvaRef}
      sirka={216}
      zarovnani={jeMoje && !zapis ? "end" : "start"}
      popisek={`Akce se zprávou: ${popisekZpravy}`}
    >
      {akce.map((polozka) => (
        <button
          key={polozka.akce}
          type="button"
          role="menuitem"
          onClick={() => {
            setMenu(false);
            onAkce?.(polozka.akce);
          }}
          className={`bez-prejeti flex min-h-[44px] w-full items-center gap-2.5 rounded-[9px] px-2.5 text-left text-[13.5px] font-medium hover:bg-povrch-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk [touch-action:manipulation] min-[90rem]:min-h-9 min-[90rem]:text-[13px] ${
            polozka.nebezpecna ? "text-akcent" : "text-inkoust"
          }`}
        >
          <Ikona nazev={polozka.ikona} className="size-4 shrink-0 min-[90rem]:size-[15px]" />
          {polozka.popisek}
        </button>
      ))}
    </NavigacniRozbalovak>
  ) : null;

  /** Three dots: hover reveals them with a mouse, tap on the message on touch. */
  const tecky = maMenu ? (
    <button
      ref={teckyRef}
      type="button"
      aria-label={`Další akce se zprávou: ${popisekZpravy}`}
      aria-haspopup="menu"
      aria-expanded={menu}
      onClick={() => setMenu((otevreno) => !otevreno)}
      className={`bez-prejeti relative inline-flex items-center justify-center rounded-md text-mech hover:bg-mlha hover:text-inkoust before:absolute before:content-[''] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk [touch-action:manipulation] ${
        // Viditelně 32 / 24 px, dotyková plocha pseudo-prvkem aspoň 44 px.
        zapis ? "h-8 w-8 before:-inset-1.5" : "bublina-tecky h-6 w-7 before:-inset-2.5"
      }`}
    >
      <Ikona nazev="ellipsis" className="size-4" />
    </button>
  ) : null;

  function otevriKlepnutim(udalost: { target: EventTarget | null }): void {
    // Odkazy, fotky, citace a jméno mají vlastní akci. Označený text se kopíruje.
    if (!maMenu) return;
    if (udalost.target instanceof Element && udalost.target.closest("a, button") !== null) return;
    if ((window.getSelection()?.toString() ?? "").length > 0) return;
    setMenu((otevreno) => !otevreno);
  }

  const citace = zprava.odpovedNa ?? null;
  const blokCitace =
    citace !== null && !smazana ? (
      <button
        type="button"
        onClick={() => posunNaZpravu(citace.id)}
        aria-label={`Odpověď na zprávu od ${citace.authorName}: ${citace.smazana ? "zpráva byla smazána" : zminkyNaJmena(citace.text, jmena)}`}
        className={`mb-1.5 flex w-full min-w-0 flex-col items-start rounded-[10px] border-l-[3px] px-2.5 py-1.5 text-left [touch-action:manipulation] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk ${
          svetlyText ? "border-papir/60 bg-papir/15 text-papir" : zapis ? "border-pole bg-papir text-mech min-[90rem]:bg-povrch-2" : "border-pole bg-papir/70 text-mech min-[90rem]:bg-povrch"
        }`}
      >
        <span className="max-w-full truncate text-[11.5px] font-semibold">{citace.authorName}</span>
        <span
          className={`line-clamp-2 max-w-full text-[12.5px] leading-[17px] ${citace.smazana ? "italic opacity-75" : "opacity-90"}`}
          style={{ overflowWrap: "anywhere" }}
        >
          {citace.smazana ? "Zpráva byla smazána" : zminkyNaJmena(citace.text, jmena)}
        </span>
      </button>
    ) : null;

  /** Side of the author: the corner towards a neighbour of the same author is smaller. */
  const rohy: string = jeMoje
    ? `rounded-br-[4px] min-[90rem]:rounded-tr-[4px] ${skrytHlavicku ? "rounded-tr-[6px]" : ""} ${pokracuje ? "min-[90rem]:rounded-br-[6px]" : "min-[90rem]:rounded-br-[14px]"}`
    : `rounded-bl-[4px] min-[90rem]:rounded-tl-[4px] ${skrytHlavicku ? "rounded-tl-[6px]" : ""} ${pokracuje ? "min-[90rem]:rounded-bl-[6px]" : "min-[90rem]:rounded-bl-[14px]"}`;
  /** Plain text: the time fits on its last line instead of a line of its own. */
  const casVRadku: boolean = !smazana && citace === null && odkazy.length === 0 && prilohyDavky.length === 0 && anketa === null;

  const upraveno =
    zprava.upravenoAt !== undefined && zprava.upravenoAt !== null && !smazana ? (
      <span className={`ml-1 text-[11px] ${svetlyText ? "text-papir/70" : "text-ink-3"}`}>(upraveno)</span>
    ) : null;

  const telo = smazana ? (
    <p className={`flex min-w-0 items-center gap-1.5 italic ${zapis ? "text-[13px] text-ink-3" : "text-[13px] leading-5 text-ink-3"}`}>
      <Ikona nazev="trash-2" className="size-3.5 shrink-0 not-italic" />
      Zpráva byla smazána
    </p>
  ) : (
    <>
      {blokCitace}
      {zprava.text.length > 0 && !jenKarta && (
        <p
          className={`min-w-0 break-words ${zapis ? `text-[13.5px] text-mech min-[90rem]:text-[13px] min-[90rem]:leading-[19px] ${maMenu ? "max-[90rem]:pr-5" : ""}` : "text-[13.5px] leading-5"}`}
          style={{ overflowWrap: "anywhere" }}
        >
          <TextZpravy text={zprava.text} svetlyText={svetlyText} ukazZminky={ukazZminky} jmena={jmena} hledat={hledat} />
          {upraveno}
          {jeOptimisticka && <span className="sr-only"> (odesílá se…)</span>}
        </p>
      )}
      {anketa !== null ? (
        <AnketaZpravy anketa={anketa} naTmavem={svetlyText} onHlas={jeOptimisticka ? undefined : onHlas} />
      ) : null}
      {zprava.text.length === 0 && jeOptimisticka && <span className="sr-only">odesílá se…</span>}
      {jenKarta ? <span className="sr-only">{zminkyNaJmena(zprava.text, jmena)}</span> : null}
      {odkazy.length > 0 || prilohyDavky.length > 0 ? (
        <div className={`flex w-full min-w-0 flex-col gap-1.5 ${zprava.text.length > 0 && !jenKarta ? "mt-2" : ""} ${zapis ? "max-w-[360px]" : ""}`}>
          {odkazy.map((url) => (
            <NahledOdkazu key={url} url={url} />
          ))}
          <PrilohyZpravy prilohy={prilohyDavky} onOtevriObrazek={onOtevriObrazek} />
        </div>
      ) : null}
    </>
  );

  if (zapis) {
    return (
      <li
        id={`zprava-${zprava.id}`}
        {...prejeti}
        className={`prejeti zprava-radek group relative grid motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-[240ms] motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
          odchazi ? "pointer-events-none grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100"
        } ${skrytHlavicku ? "-mt-1.5" : odstup ? "" : ""}`}
        aria-hidden={odchazi ? true : undefined}
      >
        {znakyPrejeti}
        <div
          className={`prejeti-obsah relative flex min-h-0 min-w-0 items-start gap-2.5 ${
            jeOptimisticka ? "opacity-70" : ""
          } ${odchazi ? "-translate-y-1" : ""}`}
        >
          <div className="relative flex w-8 shrink-0 justify-center min-[90rem]:w-[30px]">
            {skrytHlavicku ? (
              cas.length > 0 ? (
                <time
                  dateTime={zprava.createdAt}
                  className="sr-only"
                >
                  {cas}
                </time>
              ) : null
            ) : zprava.autorId !== null ? (
              <TlacitkoProfilu
                id={zprava.autorId}
                jmeno={autorPopisek}
                avatarUrl={zprava.authorAvatarUrl}
                className="h-8 w-8 shrink-0 p-0 rounded-full! focus-visible:-outline-offset-2! min-h-8!"
              >
                <AvatarVlakna jmeno={autorPopisek} url={zprava.authorAvatarUrl} />
              </TlacitkoProfilu>
            ) : (
              <AvatarVlakna jmeno={autorPopisek} url={zprava.authorAvatarUrl} />
            )}
          </div>
          <div
            ref={kotvaRef}
            onClick={otevriKlepnutim}
            className={`flex min-w-0 flex-1 flex-col gap-1 max-[90rem]:rounded-[14px] max-[90rem]:p-3 min-[90rem]:gap-0.5 ${
              smazana ? "max-[90rem]:border max-[90rem]:border-dashed max-[90rem]:border-linka" : "max-[90rem]:bg-povrch"
            }`}
          >
            {!skrytHlavicku && (
              <div className="flex min-w-0 items-baseline justify-between gap-2 min-[90rem]:justify-start min-[90rem]:gap-[7px]">
                {zprava.autorId !== null ? (
                  <TlacitkoProfilu
                    id={zprava.autorId}
                    jmeno={autorPopisek}
                    avatarUrl={zprava.authorAvatarUrl}
                    className="min-h-0! w-auto min-w-0 flex-none truncate bg-transparent p-0 text-[12.5px] font-semibold text-inkoust"
                  >
                    <span title={autorPopisek} style={{ overflowWrap: "anywhere" }}>
                      {autorPopisek}
                      {jeOrganizator ? <ZnackaOrganizatora /> : null}
                    </span>
                  </TlacitkoProfilu>
                ) : (
                  <span
                    title={autorPopisek}
                    className="min-w-0 truncate text-[12.5px] font-semibold text-inkoust"
                    style={{ overflowWrap: "anywhere" }}
                  >
                    {autorPopisek}
                    {jeOrganizator ? <ZnackaOrganizatora /> : null}
                  </span>
                )}
                {cas.length > 0 && (
                  <time dateTime={zprava.createdAt} className="shrink-0 text-[11px] text-ink-3 min-[90rem]:text-[10.5px] min-[90rem]:text-ink-5">
                    {cas}
                  </time>
                )}
              </div>
            )}
            {telo}
            {stav !== null ? <StavZpravyIkona stav={stav} sPoctem={pocetPrectenych} className="-mt-1 self-end min-[90rem]:self-start" /> : null}
            {jeOptimisticka && (
              <span role="status" className="text-[12px] font-semibold text-mech">
                Odesílá se…
              </span>
            )}
          </div>
          {tecky !== null && (
            <div
              className="zprava-nastroje absolute right-0 top-0 z-10 max-[90rem]:top-6"
              data-otevreno={menu ? "true" : "false"}
            >
              {tecky}
            </div>
          )}
          {nabidka}
        </div>
      </li>
    );
  }

  return (
    <li
      id={`zprava-${zprava.id}`}
      {...prejeti}
      className={`prejeti grid motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-[240ms] motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
        odchazi ? "pointer-events-none grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100"
      } ${skrytHlavicku ? (zapis ? "mt-1" : "") : odstup ? (zapis ? "mt-3" : "mt-4") : ""}`}
      aria-hidden={odchazi ? true : undefined}
    >
      {znakyPrejeti}
      <div
        className={`prejeti-obsah flex min-h-0 overflow-hidden ${zapis ? "items-start" : "items-end"} motion-safe:transition-transform motion-safe:duration-[240ms] motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
          zapis ? "" : "gap-2 min-[90rem]:gap-[9px]"
        } ${
          zapis || !jeMoje ? "flex-row" : "flex-row-reverse"
        } ${
          odchazi
            ? zapis
              ? "-translate-y-1"
              : jeMoje
                ? "translate-x-3"
                : "-translate-x-3"
            : "translate-x-0 translate-y-0"
        }`}
      >
      {zapis || jeMoje || bezAutora ? null : skrytHlavicku ? (
        <span
          aria-hidden="true"
          className="h-8 w-8 shrink-0 grow-0 basis-8 self-end min-[90rem]:h-[26px] min-[90rem]:w-[26px] min-[90rem]:basis-[26px]"
        />
      ) : zprava.autorId !== null ? (
        <TlacitkoProfilu
          id={zprava.autorId}
          jmeno={autorPopisek}
          avatarUrl={zprava.authorAvatarUrl}
          className="h-8 w-8 shrink-0 self-start p-0 rounded-full! focus-visible:-outline-offset-2! min-h-8! min-[90rem]:mb-4 min-[90rem]:h-[26px] min-[90rem]:w-[26px] min-[90rem]:min-h-[26px]! min-[90rem]:self-end"
        >
          <AvatarBubliny jmeno={autorPopisek} url={zprava.authorAvatarUrl} />
        </TlacitkoProfilu>
      ) : (
        <span className="self-start min-[90rem]:mb-4 min-[90rem]:self-end">
          <AvatarBubliny jmeno={autorPopisek} url={zprava.authorAvatarUrl} />
        </span>
      )}

      <div data-akce={menu ? "true" : "false"} className={`group/sloupec min-w-0 ${jenFotky ? `bublina-sloupec relative flex w-[min(280px,85%)] flex-col gap-1 min-[90rem]:w-[min(320px,85%)] ${jeMoje ? "items-end" : "items-start"}` : zapis ? "max-w-[min(36rem,100%)]" : `bublina-sloupec relative flex w-fit max-w-[min(280px,85%)] flex-col gap-1 min-[90rem]:max-w-[min(392px,85%)] ${siroka ? "!w-[min(280px,85%)] min-[90rem]:!w-[min(340px,85%)]" : ""} ${jeMoje ? "items-end" : "items-start"}`}`}>
        {bezAutora && !jeMoje ? <span className="sr-only">{autorPopisek}</span> : null}
        {!zapis && !jeMoje && !skrytHlavicku && !bezAutora ? (
          <span className="hidden min-w-0 truncate text-[11px] font-semibold text-ink-3 min-[90rem]:block" style={{ overflowWrap: "anywhere" }}>
            {autorPopisek}
            {jeOrganizator ? <ZnackaOrganizatora /> : null}
          </span>
        ) : null}
        <div
          ref={kotvaRef}
          onClick={otevriKlepnutim}
          className={
            zapis
              ? `w-fit max-w-full rounded-2xl text-inkoust ${
                  jeMoje ? "bg-okr/25" : "border border-pole bg-papir"
                } ${jenFotky ? "p-1" : "px-3 py-2"} ${jeOptimisticka ? "opacity-70" : ""}`
              : `flex max-w-full flex-col gap-1 rounded-2xl min-[90rem]:block min-[90rem]:rounded-[14px] ${
                  siroka || jenFotky ? "w-full" : ""
                } ${jenFotky || jenKarta ? "p-1" : siroka ? "p-2.5 min-[90rem]:p-2" : "px-3 py-2 min-[90rem]:px-[13px] min-[90rem]:py-[9px]"
                } ${smazana ? `border border-dashed border-linka bg-transparent ${rohy}` : jeMoje ? `bg-smrk text-povrch ${rohy}` : `bg-povrch text-inkoust min-[90rem]:bg-povrch-2 ${rohy}`} ${
                  jeOptimisticka ? "opacity-70" : ""
                }`
          }
        >
          {!zapis && !jeMoje && !skrytHlavicku && !bezAutora ? (
            <span aria-hidden="true" className="min-w-0 truncate text-[11.5px] font-semibold text-ink-3 min-[90rem]:hidden">
              {autorPopisek}
            </span>
          ) : null}
          {!skrytHlavicku && zapis && (
            <div className={zapis ? "flex min-w-0 items-baseline gap-1.5" : "flex min-w-0 items-baseline justify-between gap-2"}>
              {zprava.autorId !== null ? (
                <TlacitkoProfilu
                  id={zprava.autorId}
                  jmeno={autorPopisek}
                  avatarUrl={zprava.authorAvatarUrl}
                  className={`min-w-0 truncate bg-transparent p-0 ${
                    zapis
                      ? "min-h-0! w-auto flex-none text-[13px] font-semibold leading-tight"
                      : "min-h-[44px] flex-1 text-sm font-bold lg:text-[12px]"
                  } ${svetlyText ? "text-papir/90" : zapis ? "text-inkoust" : "text-inkoust/70"}`}
                >
                  <span title={autorPopisek} style={{ overflowWrap: "anywhere" }}>
                    {autorPopisek}
                    {jeOrganizator ? <ZnackaOrganizatora /> : null}
                  </span>
                </TlacitkoProfilu>
              ) : (
                <span
                  title={autorPopisek}
                  className={`min-w-0 truncate text-sm ${
                    zapis ? "w-auto flex-none text-[13px] font-semibold leading-tight" : "flex-1 font-bold lg:text-[12px]"
                  } ${svetlyText ? "text-papir/90" : zapis ? "text-inkoust" : "text-inkoust/70"}`}
                  style={{ overflowWrap: "anywhere" }}
                >
                  {autorPopisek}
                  {jeOrganizator ? <ZnackaOrganizatora /> : null}
                </span>
              )}
              {cas.length > 0 && (
                <time
                  dateTime={zprava.createdAt}
                  className={`shrink-0 ${
                    zapis ? "text-[12px] leading-tight" : "text-[13px]"
                  } ${svetlyText ? "text-papir/75" : zapis ? "text-mech" : "text-inkoust/55"}`}
                >
                  {cas}
                </time>
              )}
            </div>
          )}
          {(skrytHlavicku || !zapis) && cas.length > 0 && (
            <span className="sr-only">
              <time dateTime={zprava.createdAt}>{cas}</time>
            </span>
          )}
          <div className={casVRadku ? "flex min-w-0 flex-wrap items-end gap-x-2.5" : "contents"}>
          {telo}
          {!zapis && cas.length > 0 ? (
            <span
              className={`flex items-center gap-1.5 text-[11px] min-[90rem]:hidden ${casVRadku ? "ml-auto leading-5" : ""} ${jenFotky || jenKarta ? "px-1.5 pb-1" : ""} ${jeMoje && !smazana ? "text-[#d5dcc6]" : "text-ink-3"}`}
            >
              <time aria-hidden="true" dateTime={zprava.createdAt}>
                {cas}
              </time>
              {stav !== null ? <StavZpravyIkona stav={stav} sPoctem={pocetPrectenych} naTmavem className="ml-auto" /> : null}
            </span>
          ) : null}
          </div>
        </div>
        <div className={`bublina-pata flex max-w-full flex-wrap items-center gap-x-2 ${jeMoje ? "flex-row-reverse" : ""} ${
            // Počítač: uvnitř řady je čas vedle bubliny a ukáže se najetím, pod ní by zprávy odtrhl.
            pokracuje && !jeOptimisticka
              ? `min-[90rem]:absolute min-[90rem]:top-1/2 min-[90rem]:m-0 min-[90rem]:w-max min-[90rem]:max-w-none min-[90rem]:-translate-y-1/2 min-[90rem]:flex-nowrap min-[90rem]:opacity-0 min-[90rem]:group-hover/sloupec:opacity-100 min-[90rem]:group-focus-within/sloupec:opacity-100 min-[90rem]:group-data-[akce=true]/sloupec:opacity-100 ${jeMoje ? "min-[90rem]:right-full min-[90rem]:pr-2" : "min-[90rem]:left-full min-[90rem]:pl-2"}`
              : ""
          }`}>
          {stav !== null ? <StavZpravyIkona stav={stav} sPoctem={pocetPrectenych} className="max-[90rem]:hidden" /> : null}
          {cas.length > 0 ? (
            <time aria-hidden="true" dateTime={zprava.createdAt} className="hidden text-[10px] font-medium text-ink-5 min-[90rem]:block">
              {cas}
            </time>
          ) : null}
          {jeOptimisticka ? (
            <span role="status" className="text-[12px] font-semibold text-inkoust/55">
              Odesílá se…
            </span>
          ) : (
            tecky
          )}
        </div>
      </div>
      </div>
      {nabidka}
    </li>
  );
}
