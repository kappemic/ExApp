/**
 * Událost do kalendáře v telefonu jako soubor .ics (RFC 5545).
 *
 * Jednorázové přidání, žádný odběr: pozdější změna v aplikaci se do kalendáře
 * sama nepropíše. `UID` je stálé, takže nové stažení starou událost přepíše
 * a nezaloží druhou (podle toho, co kalendář umí).
 */
import type { ApiSchuzka } from "../shared/api-types";
import { isoCasNaEvropsky } from "./evropsky-cas";
import type { Expedition } from "./mock-expeditions";
import { rozlozSraz } from "./sraz";

export interface SouborKalendare {
  nazev: string;
  obsah: string;
}

/** Schůzka v aplikaci nemá konec, kalendář ho potřebuje. */
export const DELKA_SCHUZKY_MIN = 60;

const PASMO = "Europe/Prague";

/** Pravidla letního času, aby opakovaná schůzka zůstala ve stejnou hodinu celý rok. */
const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  `TZID:${PASMO}`,
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "TZNAME:CEST",
  "DTSTART:19700329T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "TZNAME:CET",
  "DTSTART:19701025T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
] as const;

function escapuj(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** Řádek smí mít 75 bajtů. Dělí se po znacích, aby se nerozsekla diakritika. */
function zalom(radek: string): string {
  const koder = new TextEncoder();
  const casti: string[] = [];
  let cast = "";
  let bajtu = 0;
  for (const znak of radek) {
    const delka = koder.encode(znak).length;
    // Pokračovací řádek začíná mezerou, ta se počítá taky.
    if (bajtu + delka > (casti.length === 0 ? 75 : 74)) {
      casti.push(cast);
      cast = "";
      bajtu = 0;
    }
    cast += znak;
    bajtu += delka;
  }
  casti.push(cast);
  return casti.join("\r\n ");
}

function posunDen(ymd: string, dni: number): string {
  const den = new Date(`${ymd}T00:00:00Z`);
  den.setUTCDate(den.getUTCDate() + dni);
  return den.toISOString().slice(0, 10);
}

function bezPomlcek(ymd: string): string {
  return ymd.replace(/-/g, "");
}

function mistniCas(ymd: string, minut: number): string {
  const den = posunDen(ymd, Math.floor(minut / 1440));
  const zbytek = minut % 1440;
  const hodiny = String(Math.floor(zbytek / 60)).padStart(2, "0");
  return `${bezPomlcek(den)}T${hodiny}${String(zbytek % 60).padStart(2, "0")}00`;
}

function razitko(ted: Date): string {
  return `${ted.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
}

function nazevSouboru(text: string): string {
  const jadro = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${jadro.length > 0 ? jadro : "udalost"}.ics`;
}

function sestav(radky: readonly string[], sPasmem: boolean): string {
  const vse = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ExApp//Kalendar//CS",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...(sPasmem ? VTIMEZONE : []),
    "BEGIN:VEVENT",
    ...radky,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${vse.map(zalom).join("\r\n")}\r\n`;
}

function textovePole(klic: string, hodnota: string): string[] {
  return hodnota.trim().length > 0 ? [`${klic}:${escapuj(hodnota.trim())}`] : [];
}

/** Výprava zabere celé dny, čas srazu je v názvu (konec výpravy aplikace nezná). */
export function kalendarVypravy(
  vyprava: Pick<Expedition, "id" | "nazev" | "datum" | "datumDo" | "sraz" | "popis">,
  odkaz: string,
  ted: Date = new Date(),
): SouborKalendare {
  const sraz = rozlozSraz(vyprava.sraz);
  const posledni = vyprava.datumDo !== null && vyprava.datumDo > vyprava.datum ? vyprava.datumDo : vyprava.datum;
  const popis = [
    vyprava.sraz.trim().length > 0 ? `Sraz: ${vyprava.sraz.trim()}` : "",
    vyprava.popis.trim(),
    odkaz,
  ]
    .filter((cast) => cast.length > 0)
    .join("\n\n");
  const radky = [
    `UID:vyprava-${vyprava.id}@exapp`,
    `DTSTAMP:${razitko(ted)}`,
    `DTSTART;VALUE=DATE:${bezPomlcek(vyprava.datum)}`,
    // Konec celodenní události je první den po ní.
    `DTEND;VALUE=DATE:${bezPomlcek(posunDen(posledni, 1))}`,
    ...textovePole("SUMMARY", sraz.cas === null ? vyprava.nazev : `${vyprava.nazev} · sraz ${sraz.cas}`),
    ...textovePole("LOCATION", sraz.misto),
    ...textovePole("DESCRIPTION", popis),
    ...(odkaz.length > 0 ? [`URL:${odkaz}`] : []),
  ];
  return { nazev: nazevSouboru(vyprava.nazev), obsah: sestav(radky, false) };
}

/**
 * První termín, od kterého má smysl schůzku přidat. Týdenní řada přeskočí
 * minulé a zrušené termíny. `null` = jednorázová schůzka už byla.
 */
export function prvniTerminDoKalendare(
  schuzka: Pick<ApiSchuzka, "opakovani" | "vynecheneVyskyty">,
  datumVyskytu: string,
  dnes: string,
): string | null {
  if (schuzka.opakovani !== "tydenni") return datumVyskytu >= dnes ? datumVyskytu : null;
  const zrusene = new Set(schuzka.vynecheneVyskyty ?? []);
  let den = datumVyskytu;
  while (den < dnes || zrusene.has(den)) den = posunDen(den, 7);
  return den;
}

/** Týdenní schůzka je opakovaná událost bez zrušených termínů. */
export function kalendarSchuzky(
  schuzka: Pick<ApiSchuzka, "id" | "nazev" | "cas" | "mistnost" | "popis" | "opakovani" | "vynecheneVyskyty">,
  od: string,
  odkaz: string,
  ted: Date = new Date(),
): SouborKalendare {
  const cas = isoCasNaEvropsky(schuzka.cas ?? "");
  const celyDen = cas.length === 0;
  const minut = celyDen ? 0 : Number(cas.slice(0, 2)) * 60 + Number(cas.slice(3, 5));
  const tydenni = schuzka.opakovani === "tydenni";
  const zrusene = tydenni
    ? [...new Set(schuzka.vynecheneVyskyty ?? [])].filter((den) => den > od).sort()
    : [];
  const radky = [
    `UID:schuzka-${schuzka.id}@exapp`,
    `DTSTAMP:${razitko(ted)}`,
    ...(celyDen
      ? [`DTSTART;VALUE=DATE:${bezPomlcek(od)}`, `DTEND;VALUE=DATE:${bezPomlcek(posunDen(od, 1))}`]
      : [
          `DTSTART;TZID=${PASMO}:${mistniCas(od, minut)}`,
          `DTEND;TZID=${PASMO}:${mistniCas(od, minut + DELKA_SCHUZKY_MIN)}`,
        ]),
    ...(tydenni ? ["RRULE:FREQ=WEEKLY"] : []),
    ...zrusene.map((den) =>
      celyDen ? `EXDATE;VALUE=DATE:${bezPomlcek(den)}` : `EXDATE;TZID=${PASMO}:${mistniCas(den, minut)}`,
    ),
    ...textovePole("SUMMARY", schuzka.nazev),
    ...textovePole("LOCATION", schuzka.mistnost ?? ""),
    ...textovePole("DESCRIPTION", [schuzka.popis.trim(), odkaz].filter((cast) => cast.length > 0).join("\n\n")),
    ...(odkaz.length > 0 ? [`URL:${odkaz}`] : []),
  ];
  return { nazev: nazevSouboru(schuzka.nazev), obsah: sestav(radky, !celyDen) };
}
