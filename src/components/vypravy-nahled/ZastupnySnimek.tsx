import { useState, type JSX } from "react";
import { urlZastupneFotky, useZastupnaFotka, type PovoleniZastupne } from "../../lib/zastupne-fotky";
import PostupnaFotka from "../fotky/PostupnaFotka";
import BezFotky from "./BezFotky";

/** Fotky, které už se jednou ukázaly. Podruhé se neprolínají. */
const ukazaneAdresy = new Set<string>();

function FotkaPresPodklad({ src }: { src: string }): JSX.Element {
  const [hotovo, setHotovo] = useState(() => ukazaneAdresy.has(src));
  return (
    <div
      className={`absolute inset-0 transition-opacity duration-300 ease-out motion-reduce:transition-none ${
        hotovo ? "opacity-100" : "opacity-0"
      }`}
    >
      <PostupnaFotka
        src={src}
        alt=""
        onLoad={() => {
          ukazaneAdresy.add(src);
          setHotovo(true);
        }}
        className="absolute inset-0 h-full w-full object-cover"
      />
    </div>
  );
}

/**
 * Stand-in picture. A finished trip never borrows one taken on another trip;
 * the calendar lets it use the cover album (`"album"`). The plain stand-in stays
 * underneath until the foreign photo has loaded.
 */
export default function ZastupnySnimek({
  id,
  povolit,
}: {
  id: string;
  povolit: PovoleniZastupne;
}): JSX.Element {
  const zdroj = useZastupnaFotka(id, povolit);
  const src = zdroj === null ? null : urlZastupneFotky(zdroj);
  return (
    <>
      <BezFotky />
      {src !== null ? <FotkaPresPodklad key={src} src={src} /> : null}
    </>
  );
}
