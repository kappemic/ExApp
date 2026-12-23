export function popisekHlasujicich(pocet: number): string {
  if (pocet === 0) return "Zatím nikdo nehlasoval";
  if (pocet === 1) return "Hlasoval 1 člověk";
  if (pocet < 5) return `Hlasovali ${pocet} lidé`;
  return `Hlasovalo ${pocet} lidí`;
}

/** Names under an option: two at most, otherwise the first and how many others, so it fits one line. */
export function popisekKdo(jmena: readonly string[]): string {
  if (jmena.length <= 2) return jmena.join(", ");
  return `${jmena[0]} a další ${jmena.length - 1}`;
}

/** "24. 12. 18:00" in the reader's time zone. */
export function formatKonecAnkety(iso: string): string {
  const datum = new Date(iso);
  const minuty = String(datum.getMinutes()).padStart(2, "0");
  return `${datum.getDate()}. ${datum.getMonth() + 1}. ${datum.getHours()}:${minuty}`;
}
