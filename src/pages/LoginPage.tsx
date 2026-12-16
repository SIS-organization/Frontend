import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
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

export default function LoginPage() {
  const { user, loading, loginAsExternal, registerExternal } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState(false);
  const [externalMode, setExternalMode] = useState<"login" | "register" | null>(null);
  const [externalName, setExternalName] = useState("");
  const [externalEmail, setExternalEmail] = useState("");
  const [externalPassword, setExternalPassword] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [externalError, setExternalError] = useState<string | null>(null);
  const [externalMessage, setExternalMessage] = useState<string | null>(null);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);

  const requested = (location.state as { from?: string } | null)?.from;

  if (loading) return null;

  if (user) {
    return <Navigate to={requested ?? homePath(user)} replace />;
  }

  const handleExternalSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!externalMode || pending) return;

    setPending(true);
    setExternalError(null);
    setExternalMessage(null);
    setVerificationToken(null);
    try {
      if (externalMode === "register") {
        const result = await registerExternal({
          name: externalName,
          email: externalEmail,
          password: externalPassword,
          acceptTerms: true,
        });
        setExternalMessage(
          result.emailVerificationRequired
            ? "Contul a fost creat. Deschide linkul trimis pe e-mail pentru a-l activa."
            : "Contul a fost creat. Te poți autentifica.",
        );
        setVerificationToken(result.verificationToken ?? null);
      } else {
        await loginAsExternal(externalEmail, externalPassword);
        navigate(requested ?? "/", { replace: true });
      }
    } catch (requestError: unknown) {
      setExternalError(
        requestError instanceof Error
          ? requestError.message
          : "Autentificarea nu a reușit. Încearcă din nou.",
      );
    } finally {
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
          Folosește contul instituțional. Rolul tău este recunoscut automat; nu trebuie să creezi un cont separat.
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
          Acces prioritar pentru comunitatea USV, cu identitate validată de instituție.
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

      {externalMode === null ? (
        <Button
          variant="outline"
          className="mt-5 inline-flex w-fit items-center gap-3 border-black/10! px-[18px] font-semibold text-heading! md:h-11!"
          disabled={pending}
          onClick={() => setExternalMode("login")}
        >
          Intră sau creează un cont extern
          <ArrowUpRightIcon className="size-4" />
        </Button>
      ) : (
        <form className="mt-5 max-w-md rounded-xl border border-black/10 bg-white p-5" onSubmit={handleExternalSubmit}>
          <h3 className="font-semibold text-heading">
            {externalMode === "register" ? "Creează un cont extern" : "Autentificare externă"}
          </h3>
          {externalMode === "register" && (
            <label className="mt-4 block text-xs font-medium text-heading">
              Nume complet
              <input
                autoComplete="name"
                className="mt-1 w-full rounded border border-black/20 px-3 py-2 text-sm"
                minLength={2}
                maxLength={100}
                required
                value={externalName}
                onChange={(event) => setExternalName(event.target.value)}
              />
            </label>
          )}
          <label className="mt-4 block text-xs font-medium text-heading">
            E-mail
            <input
              autoComplete="email"
              className="mt-1 w-full rounded border border-black/20 px-3 py-2 text-sm"
              type="email"
              maxLength={100}
              required
              value={externalEmail}
              onChange={(event) => setExternalEmail(event.target.value)}
            />
          </label>
          <label className="mt-4 block text-xs font-medium text-heading">
            Parolă
            <input
              autoComplete={externalMode === "register" ? "new-password" : "current-password"}
              className="mt-1 w-full rounded border border-black/20 px-3 py-2 text-sm"
              type="password"
              minLength={externalMode === "register" ? 10 : 1}
              maxLength={128}
              required
              value={externalPassword}
              onChange={(event) => setExternalPassword(event.target.value)}
            />
          </label>
          {externalMode === "register" && (
            <label className="mt-4 flex items-start gap-2 text-xs text-muted">
              <input
                className="mt-0.5"
                type="checkbox"
                checked={acceptTerms}
                onChange={(event) => setAcceptTerms(event.target.checked)}
                required
              />
              Accept regulamentul facilităților și politica de confidențialitate.
            </label>
          )}
          {externalError && <p role="alert" className="mt-4 text-sm text-red-700">{externalError}</p>}
          {externalMessage && <p role="status" className="mt-4 text-sm text-green-800">{externalMessage}</p>}
          {verificationToken && (
            <Link
              to={`/verifica-email?token=${encodeURIComponent(verificationToken)}`}
              className="mt-3 inline-block text-sm text-primary underline"
            >
              Deschide verificarea demonstrativă
            </Link>
          )}
          <Button
            type="submit"
            className="mt-5 w-full"
            disabled={pending || (externalMode === "register" && !acceptTerms)}
          >
            {pending ? "Se procesează…" : externalMode === "register" ? "Creează cont" : "Autentifică-te"}
          </Button>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              className="text-primary underline"
              onClick={() => {
                setExternalMode(externalMode === "register" ? "login" : "register");
                setExternalError(null);
                setExternalMessage(null);
              }}
            >
              {externalMode === "register" ? "Ai deja un cont? Intră" : "Nu ai cont? Creează unul"}
            </button>
            <button type="button" className="text-muted underline" onClick={() => setExternalMode(null)}>
              Înapoi
            </button>
          </div>
        </form>
      )}

      <p className="mt-9 text-[10px] leading-relaxed text-muted">
        Prin continuare, accepți regulamentul facilităților și politica de confidențialitate. Eligibilitatea este
        verificată conform regulilor instituției.
      </p>
    </AuthLayout>
  );
}
