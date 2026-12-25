import { useEffect, useState, type JSX } from "react";
import { SeznamIkona, SeznamKarta, SeznamRadek } from "../components/SeznamKarta";
import Ikona from "../components/Ikona";
import OznameniSheet from "../components/nastaveni/OznameniSheet";
import SpodniSheet from "../components/shell/SpodniSheet";
import { useAuth } from "../hooks/useAuth";
import { popisekClena } from "../lib/clen-popisek";
import { nactiNavrhy } from "../lib/zpevnik-api";

type Sheet = "oznameni" | "napoveda" | "o-aplikaci" | null;

function iniciály(jmeno: string, prijmeni?: string): string {
  const a = jmeno.trim().charAt(0).toUpperCase();
  const b = (prijmeni ?? "").trim().charAt(0).toUpperCase();
  return `${a}${b.length > 0 ? b : ""}` || "?";
}

const NADPIS_SEKCE = "font-sans text-[11.5px] font-semibold tracking-[0.6px] text-ink-3";

/**
 * More menu (phone tab). Install prompt is only the browser event.
 */
export default function VicePage(): JSX.Element {
  const { user, odhlasit, isAdmin, isSuperadmin, smiNastaveni, opravneni } = useAuth();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [pocetNavrhu, setPocetNavrhu] = useState(0);

  const smiFrontu =
    user?.isAdmin === true || user?.isSuperadmin === true || user?.funkce === "vedeni";

  useEffect(() => {
    if (!smiFrontu) return;
    let zije = true;
    void nactiNavrhy().then((vysledek) => {
      if (!zije || !vysledek.ok) return;
      setPocetNavrhu(vysledek.navrhy.length);
    });
    return () => {
      zije = false;
    };
  }, [smiFrontu]);

  const celeJmeno =
    user === null
      ? "Profil"
      : [user.jmeno, user.prijmeni].filter((d) => (d ?? "").trim().length > 0).join(" ");

  return (
    <main className="mx-auto w-full max-w-[46rem] px-5 pb-6 pt-4 sm:px-6 sm:pt-8 min-[90rem]:max-w-none min-[90rem]:px-10 min-[90rem]:pb-14 min-[90rem]:pt-11">
      <h1 className="font-display text-[28px] font-bold tracking-[-0.6px] text-inkoust min-[90rem]:text-[46px] min-[90rem]:leading-[45px] min-[90rem]:tracking-[-1.4px]">Více</h1>

      {user !== null ? (
        <SeznamKarta popisek="Profil" className="mt-6 min-[90rem]:mt-8">
          <SeznamRadek
            odkaz="/profil"
            vlevo={
              <span
                aria-hidden="true"
                className="flex size-12 shrink-0 items-center justify-center rounded-full bg-smrk text-[15px] font-semibold text-povrch"
              >
                {iniciály(user.jmeno, user.prijmeni)}
              </span>
            }
            nazev={<span className="text-base">{celeJmeno}</span>}
            podtitul={`${popisekClena(
              {
                clenstvi: user.clenstvi ?? "clen",
                funkce: user.funkce ?? null,
                isAdmin: user.isAdmin === true,
              },
              user.isSuperadmin === true,
            )} · Školní expediční klub`}
          />
        </SeznamKarta>
      ) : null}

      <div className="min-[90rem]:mt-8 min-[90rem]:grid min-[90rem]:grid-cols-3 min-[90rem]:items-start min-[90rem]:gap-7">
      <nav aria-label="Přehled klubu" className="mt-6 min-[90rem]:mt-0">
        <h2 className={`sr-only min-[90rem]:not-sr-only min-[90rem]:mb-2 min-[90rem]:block ${NADPIS_SEKCE}`}>Klub</h2>
        <SeznamKarta>
          {opravneni.sekceZebricky ? <SeznamRadek odkaz="/zebricky" vlevo={<SeznamIkona><Ikona nazev="trophy" className="size-4" /></SeznamIkona>} nazev={<span className="text-[15px] font-medium">Žebříčky</span>} /> : null}
          {opravneni.sekceClenove ? <SeznamRadek odkaz="/cleny" vlevo={<SeznamIkona><Ikona nazev="users" className="size-4" /></SeznamIkona>} nazev={<span className="text-[15px] font-medium">Členové</span>} /> : null}
          {opravneni.sekceStatistikyKlubu ? <SeznamRadek odkaz="/profil?tab=statistiky&pohled=klub" vlevo={<SeznamIkona><Ikona nazev="chart-column" className="size-4" /></SeznamIkona>} nazev={<span className="text-[15px] font-medium">Statistiky</span>} /> : null}
        </SeznamKarta>
      </nav>

      {smiNastaveni || opravneni.akceOznameni ? (
      <section className="mt-6 min-[90rem]:mt-0" aria-labelledby="vice-sprava">
        <h2 id="vice-sprava" className={NADPIS_SEKCE}>
          Správa klubu
        </h2>
        <SeznamKarta className="mt-2">
          {(isAdmin || isSuperadmin) ? (
            <SeznamRadek odkaz="/admin/kody" vlevo={<SeznamIkona><Ikona nazev="key-round" className="size-4" /></SeznamIkona>} nazev={<span className="text-[15px] font-medium">Pozvánkové kódy</span>} />
          ) : null}
          {smiFrontu ? (
            <SeznamRadek
              odkaz="/zpevnik/fronta"
              vlevo={<SeznamIkona><Ikona nazev="music" className="size-4" /></SeznamIkona>}
              nazev={<span className="text-[15px] font-medium">Návrhy písní</span>}
              vpravo={
                pocetNavrhu > 0 ? (
                  <span className="inline-flex h-[22px] items-center rounded-[11px] bg-akcent-100 px-2 text-xs font-semibold text-akcent">
                    {pocetNavrhu}
                  </span>
                ) : undefined
              }
            />
          ) : null}
          {opravneni.akceOznameni ? (
            <SeznamRadek odkaz="/oznameni" vlevo={<SeznamIkona><Ikona nazev="megaphone" className="size-4" /></SeznamIkona>} nazev={<span className="text-[15px] font-medium">Oznámení na Discord</span>} />
          ) : null}
          {smiNastaveni ? <SeznamRadek odkaz="/nastaveni" vlevo={<SeznamIkona><Ikona nazev="settings" className="size-4" /></SeznamIkona>} nazev={<span className="text-[15px] font-medium">Nastavení</span>} /> : null}
        </SeznamKarta>
      </section>
      ) : null}

      <section className="mt-6 min-[90rem]:mt-0" aria-labelledby="vice-aplikace">
        <h2 id="vice-aplikace" className={NADPIS_SEKCE}>
          Aplikace
        </h2>
        <SeznamKarta className="mt-2">
          <SeznamRadek onClick={() => setSheet("oznameni")} otviraDialog vlevo={<SeznamIkona><Ikona nazev="bell" className="size-4" /></SeznamIkona>} nazev="Moje oznámení" />
          <SeznamRadek onClick={() => setSheet("napoveda")} otviraDialog vlevo={<SeznamIkona ton="svetly"><Ikona nazev="info" className="size-4" /></SeznamIkona>} nazev="Nápověda" />
          <SeznamRadek onClick={() => setSheet("o-aplikaci")} otviraDialog vlevo={<SeznamIkona ton="svetly"><Ikona nazev="info" className="size-4" /></SeznamIkona>} nazev="O ExApp" />
        </SeznamKarta>
      </section>
      </div>

      <button
        type="button"
        className="nahled-press mt-6 inline-flex h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-akcent-100 px-[18px] text-sm min-[90rem]:mt-8 min-[90rem]:w-fit font-semibold text-akcent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-akcent"
        onClick={() => odhlasit()}
      >
        <Ikona nazev="log-out" className="size-4" />
        Odhlásit se
      </button>

      <OznameniSheet otevreno={sheet === "oznameni"} onZavrit={() => setSheet(null)} />

      <SpodniSheet
        otevreno={sheet === "napoveda"}
        titulek="Nápověda"
        onZavrit={() => setSheet(null)}
      >
        <p className="text-[13.5px] leading-5 text-mech">
          Výpravy a schůzky jsou na první záložce. Fotky, zpěvník a chat mají vlastní záložky dole.
          Žebříčky, členové a statistiky jsou tady ve Více. Profil otevřeš řádkem nahoře nebo ikonou
          vpravo nahoře.
        </p>
      </SpodniSheet>

      <SpodniSheet
        otevreno={sheet === "o-aplikaci"}
        titulek="O ExApp"
        onZavrit={() => setSheet(null)}
      >
        <p className="text-[13.5px] leading-5 text-mech">
          ExApp je klubová aplikace školního expedičního klubu. Drží výpravy, kalendář, fotky, zpěvník,
          chat a žebříčky na jednom místě.
        </p>
      </SpodniSheet>

    </main>
  );
}