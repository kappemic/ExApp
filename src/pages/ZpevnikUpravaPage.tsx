import { useEffect, useState, type FormEvent, type JSX } from "react";
import { useNavigate, useParams } from "react-router-dom";
import HlavickaZpet from "../components/HlavickaZpet";
import Ikona from "../components/Ikona";
import ConfirmDialog from "../components/kalendar/ConfirmDialog";
import { nactiPisen, smazPisen, upravPisen } from "../lib/zpevnik-api";
import { parsujVlozeni, textZTela } from "../shared/zpevnik";

export default function ZpevnikUpravaPage(): JSX.Element {
  const { id } = useParams();
  const navigate = useNavigate();
  const [nazev, setNazev] = useState("");
  const [autor, setAutor] = useState("");
  const [text, setText] = useState("");
  const [chyba, setChyba] = useState<string | null>(null);
  const [odesila, setOdesila] = useState(false);
  const [maze, setMaze] = useState(false);

  useEffect(() => {
    if (id === undefined) return;
    let zive = true;
    void (async (): Promise<void> => {
      const vysledek = await nactiPisen(id);
      if (!zive) return;
      if (!vysledek.ok) {
        setChyba(vysledek.chyba);
        return;
      }
      setNazev(vysledek.pisen.nazev);
      setAutor(vysledek.pisen.autor);
      setText(textZTela(vysledek.pisen.telo));
    })();
    return () => {
      zive = false;
    };
  }, [id]);

  async function odeslat(udalost: FormEvent): Promise<void> {
    udalost.preventDefault();
    if (id === undefined) return;
    const vlozeni = parsujVlozeni(text);
    if (!vlozeni.ok) {
      setChyba("Napiš aspoň jeden řádek textu.");
      return;
    }
    setOdesila(true);
    const vysledek = await upravPisen(id, nazev, autor, vlozeni.telo);
    setOdesila(false);
    if (!vysledek.ok) {
      setChyba(vysledek.chyba);
      return;
    }
    void navigate(`/zpevnik/${id}`);
  }

  async function smazat(): Promise<void> {
    if (id === undefined) return;
    const vysledek = await smazPisen(id);
    setMaze(false);
    if (!vysledek.ok) {
      setChyba(vysledek.chyba);
      return;
    }
    void navigate("/zpevnik", { replace: true });
  }

  return (
    <main className="mx-auto w-full px-4 pb-8 pt-6 sm:px-6 sm:pt-10 lg:px-8 xl:px-12">
      <HlavickaZpet
        zpet={id === undefined ? "/zpevnik" : `/zpevnik/${id}`}
        zpetPopisek="Zpět na píseň"
        titulek="Upravit píseň"
        varianta="nadpis"
      />
      <form className="mt-6 space-y-4" onSubmit={(udalost) => void odeslat(udalost)}>
        <label className="block text-sm font-bold" htmlFor="uprava-nazev">
          Název
          <input
            id="uprava-nazev"
            required
            value={nazev}
            onChange={(udalost) => setNazev(udalost.target.value)}
            className="mt-2 w-full rounded-md border border-linka bg-papir px-3 py-3 text-base"
          />
        </label>
        <label className="block text-sm font-bold" htmlFor="uprava-autor">
          Autor
          <input
            id="uprava-autor"
            required
            value={autor}
            onChange={(udalost) => setAutor(udalost.target.value)}
            className="mt-2 w-full rounded-md border border-linka bg-papir px-3 py-3 text-base"
          />
        </label>
        <label className="block text-sm font-bold" htmlFor="uprava-text">
          Text
          <textarea
            id="uprava-text"
            required
            rows={12}
            wrap="off"
            value={text}
            onChange={(udalost) => setText(udalost.target.value)}
            className="mt-2 w-full overflow-x-auto whitespace-pre rounded-md border border-linka bg-papir px-3 py-3 font-mono text-base"
          />
        </label>
        <p className="text-sm text-mech">Akordy piš na řádek nad slovy. Prázdný řádek oddělí sloku, refrén začni „R:“.</p>
        {chyba !== null && <p>{chyba}</p>}
        <button
          type="submit"
          disabled={odesila}
          className="nahled-press nahled-prejeti min-h-11 rounded-md border border-linka bg-papir px-4 py-3 text-sm font-bold text-inkoust disabled:opacity-60"
        >
          {odesila ? "Ukládám…" : "Uložit"}
        </button>
      </form>

      {id !== undefined && (
        <section aria-labelledby="smazani-pisne" className="mt-10 border-t border-linka pt-6">
          <h2 id="smazani-pisne" className="text-sm font-bold text-inkoust">
            Smazat píseň
          </h2>
          <p className="mt-1 text-sm text-mech">Píseň zmizí ze zpěvníku pro všechny. Vrátit to nejde.</p>
          <button
            type="button"
            onClick={() => setMaze(true)}
            disabled={odesila}
            className="nahled-press mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-akcent-100 px-4 text-sm font-semibold text-akcent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-akcent disabled:opacity-60"
          >
            <Ikona nazev="trash-2" className="size-4" />
            Smazat píseň
          </button>
        </section>
      )}

      <ConfirmDialog
        otevreno={maze}
        nadpis="Smazat píseň?"
        popis="Z knihy zmizí. Návrh se z toho neudělá."
        potvrditPopisek="Ano, smazat"
        onZrusit={() => setMaze(false)}
        onPotvrdit={() => void smazat()}
      />
    </main>
  );
}
