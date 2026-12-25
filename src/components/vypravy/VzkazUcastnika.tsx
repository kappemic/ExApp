import type { JSX } from "react";
import Ikona from "../Ikona";

/** Vzkaz z přihlášky. Server ho posílá jen organizátorovi, ostatním se nic nevykreslí. */
export default function VzkazUcastnika({ text }: { text: string | undefined }): JSX.Element | null {
  if (text === undefined) return null;
  return (
    <p className="mt-1 flex w-fit max-w-full items-start gap-1.5 rounded-[10px] bg-povrch-2 px-2.5 py-1.5 text-[12.5px] leading-[17px] text-mech">
      <Ikona nazev="message-circle" className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
      <span className="sr-only">Vzkaz:</span>
      <span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{text}</span>
    </p>
  );
}
