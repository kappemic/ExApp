import type { JSX, ReactNode } from "react";
import { tridaCipu } from "../ovladani";

/** Category / queue filter chips — selected state matches pen ($brand / smrk). */
export function ZpevnikChip({
  vybrany,
  children,
  onClick,
}: {
  vybrany: boolean;
  children: ReactNode;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={vybrany}
      className={tridaCipu(vybrany)}
    >
      {children}
    </button>
  );
}

export function ZpevnikChipLista({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {children}
    </div>
  );
}