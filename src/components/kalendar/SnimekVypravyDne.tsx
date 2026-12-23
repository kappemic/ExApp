import type { JSX } from "react";
import { useNahledFotkaId } from "../../hooks/useNahledFotkaId";
import { jeUplynula } from "../../lib/expedition-utils";
import type { Expedition } from "../../lib/mock-expeditions";
import VypravaNahled from "../expeditions/VypravaNahled";
import ZastupnySnimek from "../vypravy-nahled/ZastupnySnimek";

/**
 * Obrázek výpravy v náhledu dne. Proběhlá ukáže vlastní fotku z alba, ostatní
 * (a proběhlá bez fotek) fotku z alba „Náhledy výprav“. Výprava po termínu si
 * nepůjčuje fotku z jiné výpravy. Bez fotky zůstane `BezFotky`.
 */
export default function SnimekVypravyDne({ expedice }: { expedice: Expedition }): JSX.Element {
  const probehla = expedice.stav === "proběhlá";
  const fotkaId = useNahledFotkaId(expedice.id, probehla ? expedice.nahledFotkaId : null);
  if (fotkaId !== null) {
    return <VypravaNahled expeditionId={expedice.id} fotkaId={fotkaId} />;
  }
  return (
    <ZastupnySnimek
      id={expedice.id}
      povolit={probehla || jeUplynula(expedice) ? "album" : true}
    />
  );
}
