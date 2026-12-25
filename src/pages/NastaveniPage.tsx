import { useEffect, useState, type FormEvent, type JSX } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AvatarKruh from "../components/AvatarKruh";
import HlavickaZpet, { ZpetPocitac } from "../components/HlavickaZpet";
import Ikona from "../components/Ikona";
import OznameniSheet from "../components/nastaveni/OznameniSheet";
import Prepinac from "../components/Prepinac";
import { useAuth } from "../hooks/useAuth";
import { nactiCleny } from "../lib/admin-clenove";
import {
  nactiDiscordNastaveni,
  popisStavuDiscordu,
  posliZkusebniZpravu,
  ulozDiscordNastaveni,
} from "../lib/discord-api";
import { ulozOpravneni } from "../lib/opravneni-api";
import {
  KLICE_OPRAVNENI,
  NAZVY_SKUPIN,
  NAZVY_UROVNI,
  POLOZKY_OPRAVNENI,
  UROVNE_OPRAVNENI,
  type DiscordNastaveni,
  type DiscordNastaveniResponse,
  type OpravneniNastaveni,
  type KlicOpravneni,
  type SkupinaOpravneni,
  type UrovenOpravneni,
  type UserListItem,
} from "../shared/api-types";
import { TLACITKO_PRIMARNI, TLACITKO_SEKUNDARNI } from "../components/ovladani";
import SpodniSheet, { NADPIS_ODDILU_PANELU, PATICKA_SHEETU, TLACITKO_PATICKY_HLAVNI } from "../components/shell/SpodniSheet";

/** Pevná pravidla, která se nenastavují (hlídají je guardy na serveru). */
const PEVNA_PRAVIDLA: ReadonlyArray<{ popisek: string; hodnota: string }> = [
  { popisek: "Povyšovat členy", hodnota: "Hlavní admin" },
  { popisek: "Měnit profil jiného člena", hodnota: "Hlavní admin" },
  { popisek: "Mazat fotky a alba", hodnota: "Admin" },
];

const SKUPINY: readonly SkupinaOpravneni[] = ["kontakty", "sekce", "akce"];

function stejnaOpravneni(a: OpravneniNastaveni, b: OpravneniNastaveni): boolean {
  return KLICE_OPRAVNENI.every((klic) => a[klic] === b[klic]);
}

const DISCORD: ReadonlyArray<{ id: keyof DiscordNastaveni; nazev: string }> = [
  { id: "novaVyprava", nazev: "Nová výprava" },
  { id: "zmenaVypravy", nazev: "Změna výpravy" },
  { id: "zrusenaVyprava", nazev: "Zrušená výprava" },
  { id: "oznameni", nazev: "Oznámení" },
  { id: "dulezite", nazev: "Důležité v chatu" },
];

/** Krátký název úrovně v řádku seznamu. */
const HODNOTA_UROVNE: Record<UrovenOpravneni, string> = {
  clen: "Každý člen",
  aktivni: "Aktivní a výš",
  rada: "Rada a vedení",
  admin: "Jen admin",
};

/** Kdo na dané úrovni věc uvidí: vysvětlení ve výběru úrovně. */
const KDO_UVIDI: Record<UrovenOpravneni, string> = {
  clen: "Všichni členové klubu",
  aktivni: "Aktivní členové, rada a admini",
  rada: "Jen rada, vedení a admini",
  admin: "Jen admini",
};

/** Karta seznamu: povrch, vlasová linka kolem i mezi řádky. */
const KARTA =
  "m-0 list-none divide-y divide-linka overflow-hidden rounded-[14px] border border-linka bg-povrch p-0 shadow-jemny";

/** Řádek seznamu: 46 px, název vlevo, hodnota vpravo. */
const RADEK = "flex min-h-[46px] w-full items-center gap-2.5 px-3.5 text-left text-sm";

const NADPIS_SEKCE = "font-display text-[17px] font-bold tracking-[-0.3px] text-inkoust";

const POPIS_SEKCE = "mt-1 text-[12.5px] leading-[1.4] text-mech";

/** Nadpis skupiny nad kartou. */
const NADPIS_SKUPINY = `mx-1 mb-1.5 mt-4 font-sans ${NADPIS_ODDILU_PANELU}`;

const TON_STAVU = {
  ok: "bg-smrk",
  varovani: "bg-okr",
  chyba: "bg-akcent",
} as const;

/**
 * Nastavení podle ExApp.pen: oprávnění (mění je hlavní admin, ostatní je
 * jen vidí), Discord oznámení a vpravo kdo má přístup do správy.
 */
export default function NastaveniPage(): JSX.Element {
  const { user, nastaveniOpravneni, nastavOpravneni } = useAuth();
  // V adrese, aby okno šlo otevřít rovnou z nabídky účtu.
  const [parametry, setParametry] = useSearchParams();
  const jeAdmin = user?.isAdmin === true || user?.isSuperadmin === true;
  const jeHlavniAdmin = user?.isSuperadmin === true;
  const [opravneni, setOpravneni] = useState<OpravneniNastaveni>(nastaveniOpravneni);
  const [opravneniChyba, setOpravneniChyba] = useState<string | null>(null);
  const zmenenaOpravneni = !stejnaOpravneni(opravneni, nastaveniOpravneni);
  const [hlaska, setHlaska] = useState<string | null>(null);
  const [discordStav, setDiscordStav] = useState<DiscordNastaveniResponse | null>(null);
  const [discord, setDiscord] = useState<DiscordNastaveni | null>(null);
  const [discordChyba, setDiscordChyba] = useState<string | null>(null);
  const [uklada, setUklada] = useState(false);
  const [testuje, setTestuje] = useState(false);
  const [testHlaska, setTestHlaska] = useState<string | null>(null);
  const [spravci, setSpravci] = useState<UserListItem[]>([]);
  const [upravovany, setUpravovany] = useState<KlicOpravneni | null>(null);

  // Ze serveru přišlo nové nastavení: převzít ho, pokud uživatel nic nerozpracoval.
  const [puvodniOpravneni, setPuvodniOpravneni] = useState<OpravneniNastaveni>(nastaveniOpravneni);
  if (puvodniOpravneni !== nastaveniOpravneni) {
    setPuvodniOpravneni(nastaveniOpravneni);
    if (stejnaOpravneni(opravneni, puvodniOpravneni)) setOpravneni(nastaveniOpravneni);
  }

  useEffect(() => {
    if (!jeAdmin) return;
    let zije = true;
    void nactiDiscordNastaveni().then((vysledek) => {
      if (!zije) return;
      if (!vysledek.ok) {
        setDiscordChyba(vysledek.chyba);
        return;
      }
      setDiscordStav(vysledek.data);
      setDiscord(vysledek.data.nastaveni);
    });
    return () => {
      zije = false;
    };
  }, [jeAdmin]);

  useEffect(() => {
    let zije = true;
    void nactiCleny().then((vysledek) => {
      if (!zije || !vysledek.ok) return;
      setSpravci(vysledek.data.filter((clen) => clen.isSuperadmin === true || clen.isAdmin === true));
    });
    return () => {
      zije = false;
    };
  }, []);

  function naUlozit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (uklada) return;
    const ulozitDiscord = discord !== null;
    const ulozitOpravneni = jeHlavniAdmin && zmenenaOpravneni;
    if (!ulozitDiscord && !ulozitOpravneni) return;
    setUklada(true);
    setHlaska(null);
    setOpravneniChyba(null);
    void (async (): Promise<void> => {
      const chyby: string[] = [];
      if (ulozitOpravneni) {
        const zmena: Partial<OpravneniNastaveni> = {};
        for (const klic of KLICE_OPRAVNENI) {
          if (opravneni[klic] !== nastaveniOpravneni[klic]) zmena[klic] = opravneni[klic];
        }
        const vysledek = await ulozOpravneni(zmena);
        if (vysledek.ok) {
          nastavOpravneni(vysledek.data.nastaveni);
          setOpravneni(vysledek.data.nastaveni);
        } else {
          setOpravneniChyba(vysledek.chyba);
          chyby.push(vysledek.chyba);
        }
      }
      if (ulozitDiscord) {
        const vysledek = await ulozDiscordNastaveni(discord);
        if (vysledek.ok) {
          setDiscordStav(vysledek.data);
          setDiscord(vysledek.data.nastaveni);
        } else {
          chyby.push(vysledek.chyba);
        }
      }
      setUklada(false);
      setHlaska(chyby.length > 0 ? chyby[0] ?? null : "Uloženo.");
    })();
  }

  function naZkusebniZpravu(): void {
    if (testuje) return;
    setTestuje(true);
    setTestHlaska(null);
    void posliZkusebniZpravu().then(async (vysledek) => {
      setTestuje(false);
      setTestHlaska(vysledek.ok ? "Zkušební zpráva odešla, mrkni do kanálu." : vysledek.chyba);
      const obnova = await nactiDiscordNastaveni();
      if (obnova.ok) setDiscordStav(obnova.data);
    });
  }

  const stav = discordStav === null ? null : popisStavuDiscordu(discordStav.webhook, discordStav.posledniOdeslani);
  const lzeUlozit = !(uklada || (discord === null && !zmenenaOpravneni));
  const upravovanaPolozka = POLOZKY_OPRAVNENI.find((polozka) => polozka.klic === upravovany) ?? null;

  const hlaskaUlozeni =
    hlaska !== null ? (
      <p role="status" className="text-[13px] text-mech">
        {hlaska}
      </p>
    ) : null;

  return (
    <main className="mx-auto w-full max-w-[46rem] px-4 pb-8 pt-3 sm:px-6 sm:pt-8 min-[90rem]:max-w-none min-[90rem]:px-10 min-[90rem]:pb-14 min-[90rem]:pt-9">
      <HlavickaZpet zpet="/vice" zpetPopisek="Zpět na Více" titulek="Nastavení" className="min-[90rem]:hidden" />
      <ZpetPocitac zpet="/vypravy" popisek="Zpět" />
      <div className="hidden items-end justify-between gap-6 min-[90rem]:flex">
        <div>
          <h1 className="font-display text-[40px] font-bold leading-none tracking-[-1.2px] text-inkoust">Nastavení</h1>
          <p className="mt-2 text-[13.5px] text-mech">Tvoje oznámení, práva členů a co klub posílá na Discord.</p>
        </div>
        {jeAdmin ? (
          <div className="flex items-center gap-4">
            {hlaskaUlozeni}
            <button type="submit" form="nastaveni-form" disabled={!lzeUlozit} className={`${TLACITKO_PRIMARNI} !h-11`}>
              <Ikona nazev="check" className="size-4" />
              {uklada ? "Ukládám…" : "Uložit změny"}
            </button>
          </div>
        ) : null}
      </div>

      <form
        id="nastaveni-form"
        className="mt-3 grid grid-cols-1 gap-6 min-[90rem]:mt-7 min-[90rem]:grid-cols-[minmax(0,1fr)_380px] min-[90rem]:items-start min-[90rem]:gap-7"
        onSubmit={naUlozit}
      >
        <section aria-labelledby="nastaveni-opravneni" className="min-w-0">
          <h2 id="nastaveni-opravneni" className={NADPIS_SEKCE}>
            Oprávnění
          </h2>
          <p className={POPIS_SEKCE}>
            {jeHlavniAdmin
              ? "Od které úrovně člen věc vidí nebo smí. Admin smí vždy všechno."
              : "Nastavuje hlavní admin. Admin smí vždy všechno."}
          </p>

          {SKUPINY.map((skupina) => {
            const idSkupiny = `nastaveni-skupina-${skupina}`;
            return (
              <div key={skupina}>
                <h3 id={idSkupiny} className={NADPIS_SKUPINY}>
                  {NAZVY_SKUPIN[skupina]}
                </h3>
                <ul aria-labelledby={idSkupiny} className={KARTA}>
                  {POLOZKY_OPRAVNENI.filter((polozka) => polozka.skupina === skupina).map((polozka) => {
                    const hodnota = (jeHlavniAdmin ? opravneni : nastaveniOpravneni)[polozka.klic];
                    const zmeneno = jeHlavniAdmin && hodnota !== nastaveniOpravneni[polozka.klic];
                    const vnitrek = (
                      <>
                        <span className="min-w-0 flex-1 truncate font-semibold text-inkoust">{polozka.nazev}</span>
                        <span className={`shrink-0 text-[13px] ${zmeneno ? "font-semibold text-smrk" : "text-mech"}`}>
                          {HODNOTA_UROVNE[hodnota]}
                        </span>
                      </>
                    );
                    return (
                      <li key={polozka.klic}>
                        {jeHlavniAdmin ? (
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            disabled={uklada}
                            onClick={() => setUpravovany(polozka.klic)}
                            className={`${RADEK} nahled-press bez-prejeti touch-manipulation focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk disabled:opacity-60 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-mlha/50`}
                          >
                            {vnitrek}
                            <Ikona nazev="chevron-right" className="size-4 shrink-0 text-ink-4" />
                          </button>
                        ) : (
                          <div className={RADEK}>{vnitrek}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}

          <h3 id="nastaveni-pevne" className={NADPIS_SKUPINY}>
            Pevně dané
          </h3>
          <ul aria-labelledby="nastaveni-pevne" className={KARTA}>
            {PEVNA_PRAVIDLA.map((polozka) => (
              <li key={polozka.popisek} className={RADEK}>
                <span className="min-w-0 flex-1 font-medium text-inkoust">{polozka.popisek}</span>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[12.5px] text-ink-3">
                  <Ikona nazev="lock" className="size-3.5" />
                  {polozka.hodnota}
                </span>
              </li>
            ))}
          </ul>
          {opravneniChyba !== null ? (
            <p role="alert" className="mt-3 text-[13px] font-semibold text-red-800">{opravneniChyba}</p>
          ) : null}
        </section>

        {/* Telefon: oznámení úplně nahoře, Discord pod oprávněními, Přístup až za tlačítkem Uložit. Počítač: všechno v pravém sloupci. */}
        <div className="contents min-[90rem]:flex min-[90rem]:flex-col min-[90rem]:gap-6">
          <div className={`${KARTA} order-first min-[90rem]:order-none`}>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setParametry({ okno: "oznameni" }, { replace: true })}
              className={`${RADEK} nahled-press bez-prejeti touch-manipulation focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-smrk [@media(hover:hover)_and_(pointer:fine)]:hover:bg-mlha/50`}
            >
              <Ikona nazev="bell" className="size-4 shrink-0 text-mech" />
              <span className="min-w-0 flex-1 font-semibold text-inkoust">Moje oznámení</span>
              <Ikona nazev="chevron-right" className="size-4 shrink-0 text-ink-4" />
            </button>
          </div>
          {spravci.length > 0 ? (
            <section
              aria-labelledby="nastaveni-pristup"
              className="order-last rounded-[14px] border border-linka bg-povrch p-4 shadow-jemny min-[90rem]:order-none"
            >
              <h2 id="nastaveni-pristup" className={NADPIS_SEKCE}>
                Přístup
              </h2>
              <p className={POPIS_SEKCE}>Kdo smí do správy klubu.</p>
              <ul className="m-0 mt-3 flex list-none flex-col gap-2.5 p-0">
                {spravci.map((clen) => (
                  <li key={clen.id} className="flex items-center gap-2.5">
                    <AvatarKruh jmeno={clen.jmeno} url={clen.avatarUrl} ton={clen.id === user?.id ? "moje" : "cizi"} velikost={28} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-inkoust">{clen.jmeno}</span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-[3px] text-[10.5px] font-semibold ${
                        clen.isSuperadmin === true ? "bg-okr-100 text-okr" : "bg-povrch-2 text-ink-3"
                      }`}
                    >
                      {clen.isSuperadmin === true ? "hlavní admin" : "admin"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {jeAdmin ? (
            <section aria-labelledby="nastaveni-discord" className="min-w-0">
              <div className="flex items-center justify-between gap-3">
                <h2 id="nastaveni-discord" className={NADPIS_SEKCE}>
                  Discord
                </h2>
                <Link
                  to="/oznameni"
                  className="inline-flex min-h-11 items-center gap-1.5 text-[12.5px] font-semibold text-smrk underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-smrk"
                >
                  <Ikona nazev="megaphone" className="size-4" />
                  Napsat oznámení
                </Link>
              </div>
              <div className="mt-1 overflow-hidden rounded-[14px] border border-linka bg-povrch shadow-jemny">
                {stav !== null ? (
                  <p role="status" className="flex items-start gap-2 border-b border-linka bg-zahlavi px-3.5 py-2.5 text-[12.5px] text-mech">
                    <span aria-hidden="true" className={`mt-[5px] size-[7px] shrink-0 rounded-full ${TON_STAVU[stav.ton]}`} />
                    {stav.text}
                  </p>
                ) : null}
                {discordChyba !== null ? (
                  <p role="alert" className="px-3.5 py-3 text-[13px] font-semibold text-red-800">{discordChyba}</p>
                ) : discord === null ? (
                  <p className="px-3.5 py-3 text-[13px] text-mech">Načítám…</p>
                ) : (
                  <ul className="m-0 list-none divide-y divide-linka p-0">
                    {DISCORD.map((polozka) => (
                      <li key={polozka.id} className={RADEK}>
                        <span className="min-w-0 flex-1 font-medium text-inkoust">{polozka.nazev}</span>
                        <Prepinac
                          zapnuto={discord[polozka.id]}
                          disabled={uklada}
                          onZmena={(zapnuto) => setDiscord((pred) => (pred === null ? pred : { ...pred, [polozka.id]: zapnuto }))}
                          popisek={`Discord: ${polozka.nazev}`}
                        />
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex items-center justify-between gap-3 border-t border-linka bg-zahlavi py-1.5 pl-3.5 pr-1.5">
                  <p className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-3">
                    <Ikona nazev="lock" className="size-3.5 shrink-0" />
                    Webhook je jen na serveru
                  </p>
                  <button
                    type="button"
                    onClick={naZkusebniZpravu}
                    disabled={testuje || discordStav?.webhook !== "nastaveny"}
                    className={`${TLACITKO_SEKUNDARNI} !h-11 !px-3 text-[12.5px]`}
                  >
                    {testuje ? "Posílám…" : "Zkušební zpráva"}
                  </button>
                </div>
                {testHlaska !== null ? (
                  <p role="status" className="border-t border-linka px-3.5 py-2.5 text-[12.5px] text-mech">
                    {testHlaska}
                  </p>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>

        {jeAdmin ? (
          <div className="flex flex-col gap-3 min-[90rem]:hidden">
            {hlaskaUlozeni}
            <button type="submit" disabled={!lzeUlozit} className={`${TLACITKO_PRIMARNI} !h-11 w-full`}>
              <Ikona nazev="check" className="size-4" />
              {uklada ? "Ukládám…" : "Uložit změny"}
            </button>
          </div>
        ) : null}
      </form>

      <OznameniSheet
        otevreno={parametry.get("okno") === "oznameni"}
        onZavrit={() => setParametry({}, { replace: true })}
      />

      <SpodniSheet
        otevreno={upravovanaPolozka !== null}
        titulek={upravovanaPolozka?.nazev ?? ""}
        podtitul={upravovanaPolozka?.popis}
        sirka={420}
        onZavrit={() => setUpravovany(null)}
      >
        {upravovanaPolozka !== null ? (
          <fieldset className="-mx-5 my-0 border-0 p-0 min-[90rem]:-mx-[22px]">
            <legend className="sr-only">Od které úrovně</legend>
            {UROVNE_OPRAVNENI.map((uroven) => {
              const vybrano = opravneni[upravovanaPolozka.klic] === uroven;
              return (
                <label
                  key={uroven}
                  className={`flex min-h-[56px] cursor-pointer items-center gap-3 border-t border-linka px-5 py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-smrk min-[90rem]:px-[22px] ${
                    vybrano ? "bg-mlha/50" : "[@media(hover:hover)_and_(pointer:fine)]:hover:bg-povrch-2"
                  }`}
                >
                  <input
                    type="radio"
                    name="uroven-opravneni"
                    value={uroven}
                    checked={vybrano}
                    onChange={() => setOpravneni((pred) => ({ ...pred, [upravovanaPolozka.klic]: uroven }))}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={`size-5 shrink-0 rounded-full ${vybrano ? "border-[6px] border-smrk" : "border-[1.5px] border-pole"}`}
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-semibold text-inkoust">{NAZVY_UROVNI[uroven]}</span>
                    <span className="text-xs text-ink-3">{KDO_UVIDI[uroven]}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>
        ) : null}
        <div className={PATICKA_SHEETU}>
          <button type="button" onClick={() => setUpravovany(null)} className={TLACITKO_PATICKY_HLAVNI}>
            Hotovo
          </button>
        </div>
      </SpodniSheet>
    </main>
  );
}
