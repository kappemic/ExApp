import type { JSX } from "react";
import Ikona from "../Ikona";

/**
 * The only stand-in for a trip photo: loading, missing and failed look the
 * same everywhere. Deliberately not a picture, so nobody takes it for a photo.
 */
export default function BezFotky(): JSX.Element {
  return (
    <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center bg-mlha text-smrk/35">
      <Ikona nazev="image" className="size-7" />
    </span>
  );
}
