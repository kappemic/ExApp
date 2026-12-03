import type { JSX } from "react";
import { useNavigate } from "react-router-dom";
import { NavrhPisneForm } from "../components/zpevnik/NavrhPisneForm";
import HlavickaZpet from "../components/HlavickaZpet";

export default function ZpevnikNavrhPage(): JSX.Element {
  const navigate = useNavigate();

  return (
    <main className="mx-auto w-full max-w-[46rem] px-5 pb-6 pt-4 sm:px-6 sm:pt-8 min-[90rem]:max-w-none min-[90rem]:px-10 min-[90rem]:pb-14 min-[90rem]:pt-11">
      <HlavickaZpet zpet="/zpevnik" zpetPopisek="Zpět do zpěvníku" titulek="Návrh písně" className="min-[90rem]:hidden" />
      <NavrhPisneForm
        stranka
        onZavrit={() => void navigate("/zpevnik")}
        onHotovo={() => void navigate("/zpevnik/fronta")}
      />
    </main>
  );
}
