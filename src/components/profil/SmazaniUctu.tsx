import { useId, useState, type FormEvent, type JSX } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { VALIDACE } from "../../shared/api-types";
import { POLE_FORMULARE, POPISEK_POLE } from "../formular-tridy";
import SpodniSheet, { PATICKA_SHEETU, TLACITKO_PATICKY_SMAZAT, TLACITKO_PATICKY_ZRUSIT } from "../shell/SpodniSheet";

/** Konec profilu: tichý řádek, potvrzení heslem je až v panelu. */
export default function SmazaniUctu(): JSX.Element {
  const { smazVlastniUcet } = useAuth();
  const navigate = useNavigate();
  const id = useId();
  const [otevreno, setOtevreno] = useState(false);
  const [heslo, setHeslo] = useState("");
  const [chybaHesla, setChybaHesla] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [maze, setMaze] = useState(false);

  function zavri(): void {
    if (maze) return;
    setOtevreno(false);
    setHeslo("");
    setChybaHesla(null);
    setChyba(null);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (maze || heslo.length === 0) return;
    setMaze(true);
    setChybaHesla(null);
    setChyba(null);
    const vysledek = await smazVlastniUcet(heslo);
    if (vysledek.uspech) {
      navigate("/", { replace: true });
      return;
    }
    setMaze(false);
    const uPole = vysledek.chybyPoli.heslo ?? null;
    setChybaHesla(uPole);
    if (uPole === null) setChyba(vysledek.chyba);
  }

  return (
    <>
      <section
        aria-labelledby={`${id}-nadpis`}
        className="flex items-center justify-between gap-4 rounded-2xl border border-linka bg-povrch p-4 min-[90rem]:p-5 min-[90rem]:shadow-denik"
      >
        <h3 id={`${id}-nadpis`} className="font-sans text-[15px] font-semibold tracking-normal text-inkoust">
          Smazat účet
        </h3>
        <button
          type="button"
          onClick={() => setOtevreno(true)}
          className="nahled-press inline-flex h-11 shrink-0 items-center rounded-xl border border-linka bg-povrch px-4 text-sm font-semibold text-akcent hover:bg-akcent-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-akcent"
        >
          Smazat…
        </button>
      </section>

      <SpodniSheet otevreno={otevreno} titulek="Smazat účet?" podtitul="Nejde to vrátit. Zprávy a fotky zůstanou bez tvého jména." sirka={440} onZavrit={zavri}>
        <form noValidate aria-busy={maze} onSubmit={(e) => void onSubmit(e)}>
          <div className="flex flex-col gap-[18px]">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-heslo`} className={POPISEK_POLE}>
                Tvoje heslo
              </label>
              <input
                id={`${id}-heslo`}
                type="password"
                name="heslo"
                autoComplete="current-password"
                value={heslo}
                disabled={maze}
                maxLength={VALIDACE.hesloMaxDelka}
                onChange={(e) => {
                  setHeslo(e.target.value);
                  setChybaHesla(null);
                }}
                aria-invalid={chybaHesla !== null}
                aria-describedby={chybaHesla !== null ? `${id}-heslo-chyba` : undefined}
                className={`${POLE_FORMULARE} disabled:opacity-60 ${chybaHesla !== null ? "!border-akcent" : ""}`}
              />
              {chybaHesla !== null ? (
                <p id={`${id}-heslo-chyba`} role="alert" className="text-[12.5px] font-semibold text-akcent">
                  {chybaHesla}
                </p>
              ) : null}
            </div>
            {chyba !== null ? (
              <p role="alert" className="rounded-[10px] bg-[#fbede7] p-3 text-[13px] leading-[18px] text-[#7a3a1b]">
                {chyba}
              </p>
            ) : null}
          </div>
          <div className={PATICKA_SHEETU}>
            <button type="button" onClick={zavri} disabled={maze} className={TLACITKO_PATICKY_ZRUSIT}>
              Zrušit
            </button>
            <button type="submit" disabled={maze || heslo.length === 0} className={TLACITKO_PATICKY_SMAZAT}>
              {maze ? "Mažu…" : "Smazat účet"}
            </button>
          </div>
        </form>
      </SpodniSheet>
    </>
  );
}
