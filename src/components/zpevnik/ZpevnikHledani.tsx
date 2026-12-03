import type { JSX } from "react";
import Ikona from "../Ikona";
import { POLE_HLEDANI } from "../ovladani";

/** Songbook search field with pen-style rounded bar. */
export function ZpevnikHledani({
  id,
  value,
  onChange,
  placeholder = "Hledat píseň",
}: {
  id: string;
  value: string;
  onChange: (hodnota: string) => void;
  placeholder?: string;
}): JSX.Element {
  return (
    <label className="relative block" htmlFor={id}>
      <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-ink-3" aria-hidden="true">
        <Ikona nazev="search" className="size-4 min-[90rem]:size-[17px]" />
      </span>
      <input
        id={id}
        value={value}
        onChange={(udalost) => onChange(udalost.target.value)}
        placeholder={placeholder}
        className={POLE_HLEDANI}
      />
    </label>
  );
}