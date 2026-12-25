import { useState, type FormEvent, type JSX } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import AuthRozlozeni from "../components/Auth/AuthRozlozeni";
import {
  AuthChyba,
  AuthHeslo,
  AuthKdeKodVzit,
  AuthKod,
  AuthNadpis,
  AuthOdkaz,
  AuthPrimarniTlacitko,
  AuthSpodek,
  AuthVstup,
} from "../components/Auth/authVstupy";
import { useAuth, type PoleObnovy } from "../hooks/useAuth";
import { VALIDACE } from "../shared/api-types";

type ChybyPoli = Partial<Record<PoleObnovy, string>>;

/** E-mail napsaný na přihlášení se přenese sem, ať se nepíše dvakrát. */
function emailZPrihlaseni(stav: unknown): string {
  if (typeof stav !== "object" || stav === null) return "";
  const { email } = stav as { email?: unknown };
  return typeof email === "string" ? email : "";
}

/** Nové heslo s jednorázovým kódem od hlavního admina, logika je v useAuth. */
export default function ObnovaHeslaPage(): JSX.Element {
  const { user, obnovHeslo } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [email, setEmail] = useState(() => emailZPrihlaseni(state));
  const [kod, setKod] = useState("");
  const [heslo, setHeslo] = useState("");
  const [ukazatHeslo, setUkazatHeslo] = useState(false);
  const [chyby, setChyby] = useState<ChybyPoli>({});
  const [formChyba, setFormChyba] = useState<string | null>(null);
  const [odesilaSe, setOdesilaSe] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (odesilaSe) return;
    setOdesilaSe(true);
    setFormChyba(null);
    const vysledek = await obnovHeslo({ email, kod, heslo });
    if (vysledek.uspech) {
      navigate("/vypravy", { replace: true });
      return;
    }
    setChyby(vysledek.chybyPoli);
    setFormChyba(vysledek.chyba);
    setOdesilaSe(false);
  }

  if (user !== null) return <Navigate to="/vypravy" replace />;

  return (
    <AuthRozlozeni>
      <AuthNadpis>Nastav si nové heslo</AuthNadpis>

      <form
        onSubmit={onSubmit}
        noValidate
        aria-describedby={formChyba !== null ? "obnova-chyba" : undefined}
        className="flex flex-1 flex-col gap-5 lg:flex-none lg:gap-[22px]"
      >
        {formChyba !== null ? <AuthChyba id="obnova-chyba">{formChyba}</AuthChyba> : null}

        <AuthKod
          id="obnova-kod"
          label="Kód pro nové heslo"
          chyba={chyby.kod}
          hodnota={kod}
          onZmena={(novy) => {
            setKod(novy);
            setChyby((predchozi) => ({ ...predchozi, kod: undefined }));
          }}
          onChybaVlozeni={setFormChyba}
        />

        <AuthKdeKodVzit>
          Napiš si o něj hlavnímu adminovi.
        </AuthKdeKodVzit>

        <AuthVstup
          id="obnova-email"
          label="E-mail"
          chyba={chyby.email}
          ikona="mail"
          vstup={{
            name: "email",
            type: "email",
            autoComplete: "email",
            inputMode: "email",
            value: email,
            onChange: (e) => setEmail(e.target.value),
            placeholder: "jmeno@email.cz",
          }}
        />

        <AuthHeslo
          id="obnova-heslo"
          label="Nové heslo"
          chyba={chyby.heslo}
          ukazat={ukazatHeslo}
          onUkazat={() => setUkazatHeslo((v) => !v)}
          vstup={{
            name: "heslo",
            autoComplete: "new-password",
            value: heslo,
            onChange: (e) => setHeslo(e.target.value),
            placeholder: `Aspoň ${VALIDACE.hesloMinDelka} znaků`,
            maxLength: VALIDACE.hesloMaxDelka,
          }}
        />

        <AuthSpodek>
          <AuthPrimarniTlacitko type="submit" disabled={odesilaSe}>
            {odesilaSe ? "Ukládám…" : "Uložit a přihlásit se"}
          </AuthPrimarniTlacitko>
          <AuthOdkaz otazka="Vzpomínáš si na heslo?" odkaz="Přihlásit se" cil="/login" />
        </AuthSpodek>
      </form>
    </AuthRozlozeni>
  );
}
