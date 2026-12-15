import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import AuthLayout from "../components/auth/AuthLayout";
import Button from "../components/common/Button";
import { homePath } from "../api/auth";
import { useAuth } from "../context/useAuth";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  CircleCheckIcon,
  LandmarkIcon,
  ShieldCheckIcon,
} from "../components/auth/LoginIcons";

// Pagina de login (KAN-23), după designul „Autentificare” din Figma.
export default function LoginPage() {
  const { user, loading, loginAsGuest } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requested = (location.state as { from?: string } | null)?.from;

  if (loading) {
    return null;
  }

  if (user) {
    // Pagina cerută înainte de autentificare sau pagina de pornire a rolului.
    return <Navigate to={requested ?? homePath(user)} replace />;
  }

  const handleGuestLogin = async () => {
    setPending(true);
    setError(null);
    try {
      await loginAsGuest();
    } catch {
      setError("Autentificarea nu a reușit. Încearcă din nou.");
      setPending(false);
    }
  };

  return (
    <AuthLayout>
      <p className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-wide text-primary">
        <ShieldCheckIcon className="size-4" />
        Autentificare securizată
      </p>
      <h1 className="mt-4 text-[40px] leading-[1.15] font-normal tracking-tight text-heading">
        Bine ai venit
        <br />
        în USV Sport.
      </h1>
      <p className="mt-6 text-sm text-muted">
        Intră în cont pentru a vedea disponibilitatea și a-ți rezerva următoarea oră de sport.
      </p>

      <div className="mt-7 rounded-2xl border border-black/10 bg-white p-6">
        <div className="flex items-start gap-4">
          <LandmarkIcon className="size-7 shrink-0 text-heading" />
          <div>
            <h2 className="text-[17px] text-heading">Faci parte din USV?</h2>
            <p className="mt-0.5 text-xs text-muted">Studenți și cadre didactice</p>
          </div>
        </div>
        <p className="mt-5 text-[13px] leading-relaxed text-muted">
          Intră în cont sau creează unul cu adresa instituțională. Rolul tău este recunoscut automat.
        </p>
        <Button
          className="mt-5 inline-flex items-center gap-3 px-[18px] font-semibold md:h-11!"
          disabled={pending}
          onClick={() => navigate("/login/usv", { state: location.state })}
        >
          Continuă cu contul USV
          <ArrowRightIcon className="size-4" />
        </Button>
        <p className="mt-5 flex items-center gap-2 text-[11px] text-primary">
          <CircleCheckIcon className="size-4 shrink-0" />
          Ai 4 programări cu reducere în fiecare lună.
        </p>
      </div>

      <div className="my-6 flex items-center gap-3 text-[10px] uppercase text-muted">
        <span className="h-px flex-1 bg-black/10" />
        Sau
        <span className="h-px flex-1 bg-black/10" />
      </div>

      <div className="flex items-center justify-between gap-4">
        <h2 className="text-[15px] text-heading">Nu ai un cont instituțional?</h2>
        <span className="rounded bg-black/5 px-2 py-1 text-[11px] font-medium text-heading/80">Public extern</span>
      </div>
      <p className="mt-4 text-[13px] leading-relaxed text-muted">
        Accesul publicului extern are prioritate redusă și este limitat la intervalele eligibile rămase după
        activitățile și rezervările comunității USV.
      </p>
      <Button
        variant="outline"
        className="mt-5 inline-flex w-fit items-center gap-3 border-black/10! px-[18px] font-semibold text-heading! md:h-11!"
        disabled={pending}
        onClick={handleGuestLogin}
      >
        {pending ? "Se conectează…" : "Continuă ca public extern"}
        <ArrowUpRightIcon className="size-4" />
      </Button>

      {error && (
        <p role="alert" className="mt-5 text-sm text-red-600">
          {error}
        </p>
      )}

      <p className="mt-9 text-[10px] leading-relaxed text-muted">
        Prin continuare, accepți regulamentul facilităților și politica de confidențialitate. Eligibilitatea este
        verificată conform regulilor instituției.
      </p>
    </AuthLayout>
  );
}
