import { useEffect, useState, type JSX } from "react";
import { urlSouboruFotky } from "../../lib/expedition-fotky";
import PostupnaFotka from "../fotky/PostupnaFotka";
import BezFotky from "../vypravy-nahled/BezFotky";

export interface VypravaNahledProps {
  expeditionId: string;
  /** `null` keeps the plain stand-in. */
  fotkaId: string | null;
}

/**
 * Expedition cover. The highlight photo fills the frame; the stand-in
 * underneath shows while it loads, when there is none and when it fails.
 */
export default function VypravaNahled({ expeditionId, fotkaId }: VypravaNahledProps): JSX.Element {
  const [rozbita, setRozbita] = useState<boolean>(false);

  useEffect(() => {
    setRozbita(false);
  }, [expeditionId, fotkaId]);

  return (
    <>
      <BezFotky />
      {fotkaId !== null && !rozbita ? (
        <PostupnaFotka
          src={urlSouboruFotky(expeditionId, fotkaId)}
          alt="Náhled výpravy"
          loading="lazy"
          // Transparent text: the alt must not flash over the stand-in while loading.
          className="absolute inset-0 h-full w-full object-cover text-transparent"
          onError={() => setRozbita(true)}
        />
      ) : null}
    </>
  );
}
