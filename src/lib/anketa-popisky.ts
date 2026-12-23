export function popisekHlasujicich(pocet: number): string {
  if (pocet === 0) return "Zatím nikdo nehlasoval";
  if (pocet === 1) return "Hlasoval 1 člověk";
  if (pocet < 5) return `Hlasovali ${pocet} lidé`;
  return `Hlasovalo ${pocet} lidí`;
}

/** Names under an option: two of them and the number of the others. */
export function popisekKdo(jmena: readonly string[]): string {
  if (jmena.length <= 2) return jmena.join(", ");
  const dalsich = jmena.length - 2;
  return `${jmena.slice(0, 2).join(", ")} a ${dalsich === 1 ? "1 další" : `další ${dalsich}`}`;
}

/** "24. 12. 18:00" in the reader's time zone. */
export function formatKonecAnkety(iso: string): string {
  const datum = new Date(iso);
  const minuty = String(datum.getMinutes()).padStart(2, "0");
  return `${datum.getDate()}. ${datum.getMonth() + 1}. ${datum.getHours()}:${minuty}`;
}
