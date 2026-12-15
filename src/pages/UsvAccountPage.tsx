import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { homePath } from "../api/auth";
import { ApiError } from "../api/client";
import AuthLayout from "../components/auth/AuthLayout";
import { ArrowRightIcon, CircleCheckIcon, ShieldCheckIcon } from "../components/auth/LoginIcons";
import Button from "../components/common/Button";
import { useAuth } from "../context/useAuth";

type Mode = "login" | "register";
type Field = "firstName" | "lastName" | "email" | "password" | "confirm";
type Values = Record<Field, string>;
type Errors = Partial<Record<Field, string>>;

const MIN_PASSWORD_LENGTH = 8;
const USV_EMAIL = /^[^\s@]+@(student\.usv|usm)\.ro$/i;
const emptyValues: Values = { firstName: "", lastName: "", email: "", password: "", confirm: "" };

const copy = {
  login: {
    title: "Intră în contul USV.",
    text: "Folosește adresa instituțională și parola contului tău.",
    submit: "Intră în cont",
    pending: "Se conectează…",
    switchText: "Nu ai cont?",
    switchAction: "Creează unul",
  },
  register: {
    title: "Creează-ți contul USV.",
    text: "Ai nevoie de o adresă instituțională. Rolul tău este recunoscut automat după ea.",
    submit: "Creează contul",
    pending: "Se creează contul…",
    switchText: "Ai deja cont?",
    switchAction: "Intră în cont",
  },
};

function validate(mode: Mode, values: Values): Errors {
  const errors: Errors = {};
  if (!USV_EMAIL.test(values.email.trim())) {
    errors.email = "Folosește o adresă @student.usv.ro sau @usm.ro.";
  }
  if (mode === "login") {
    if (!values.password) errors.password = "Scrie parola.";
    return errors;
  }
  if (!values.firstName.trim()) errors.firstName = "Scrie prenumele.";
  if (!values.lastName.trim()) errors.lastName = "Scrie numele.";
  if (values.password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Parola trebuie să aibă cel puțin ${MIN_PASSWORD_LENGTH} caractere.`;
  }
  if (values.confirm !== values.password) errors.confirm = "Parolele nu sunt la fel.";
  return errors;
}

// Mesajele pentru utilizator vin de la server; restul erorilor (rețea, 404, 500) primesc un text general.
function submitErrorMessage(error: unknown): string {
  if (error instanceof ApiError && [400, 401, 403, 409, 422].includes(error.status)) return error.message;
  return "Cererea nu a reușit. Încearcă din nou.";
}

// Pagina deschisă de „Continuă cu contul USV”: intrare în cont sau cont nou.
export default function UsvAccountPage() {
  const { user, loading, loginWithUsv, registerWithUsv } = useAuth();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>("login");
  const [values, setValues] = useState<Values>(emptyValues);
  const [errors, setErrors] = useState<Errors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);

  if (loading) {
    return null;
  }

  if (user) {
    // Pagina cerută înainte de autentificare sau pagina de pornire a rolului (administratorul: /admin).
    return <Navigate to={(location.state as { from?: string } | null)?.from ?? homePath(user)} replace />;
  }

  const text = copy[mode];

  const changeMode = (next: Mode) => {
    setMode(next);
    setValues((current) => ({ ...current, password: "", confirm: "" }));
    setErrors({});
    setSubmitError(null);
    setShowPassword(false);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const found = validate(mode, values);
    setErrors(found);
    setSubmitError(null);
    const firstInvalid = Array.from(form.querySelectorAll("input")).find((input) => found[input.name as Field]);
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    const { firstName, lastName, password } = values;
    const email = values.email.trim();
    setPending(true);
    try {
      await (mode === "login"
        ? loginWithUsv({ email, password })
        : registerWithUsv({ email, password, firstName: firstName.trim(), lastName: lastName.trim() }));
    } catch (error: unknown) {
      setSubmitError(submitErrorMessage(error));
      setPending(false);
    }
  };

  const field = (name: Field, label: string, autoComplete: string, type = "text") => (
    <div className="min-w-0">
      <label htmlFor={name} className="text-[13px] font-semibold text-heading">
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        autoComplete={autoComplete}
        maxLength={name === "firstName" || name === "lastName" ? 50 : 100}
        value={values[name]}
        disabled={pending}
        aria-invalid={errors[name] !== undefined}
        aria-describedby={errors[name] ? `${name}-error` : undefined}
        onChange={(event) => {
          const { value } = event.target;
          setValues((current) => ({ ...current, [name]: value }));
          setErrors((current) => ({ ...current, [name]: undefined }));
        }}
        className={`mt-1.5 h-11 w-full rounded-lg border bg-white px-3.5 text-sm text-heading outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 ${
          errors[name] ? "border-red-600" : "border-black/15"
        }`}
      />
      {errors[name] && (
        <p id={`${name}-error`} className="mt-1.5 text-xs text-red-600">
          {errors[name]}
        </p>
      )}
    </div>
  );

  const passwordType = showPassword ? "text" : "password";

  return (
    <AuthLayout>
      <Link to="/login" state={location.state} className="mb-6 w-fit text-[13px] font-semibold text-primary hover:underline">
        ← Înapoi
      </Link>
      <p className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-wide text-primary">
        <ShieldCheckIcon className="size-4" />
        Studenți și cadre didactice
      </p>
      <h1 className="mt-4 text-[34px] leading-[1.15] font-normal tracking-tight text-heading md:text-[40px]">{text.title}</h1>
      <p className="mt-4 text-sm leading-relaxed text-muted">{text.text}</p>

      <form noValidate onSubmit={handleSubmit} className="mt-7 flex flex-col gap-4 rounded-2xl border border-black/10 bg-white p-6">
        {mode === "register" && (
          <div className="grid gap-4 sm:grid-cols-2">
            {field("firstName", "Prenume", "given-name")}
            {field("lastName", "Nume", "family-name")}
          </div>
        )}
        {field("email", "E-mail instituțional", "email", "email")}
        {field("password", "Parolă", mode === "login" ? "current-password" : "new-password", passwordType)}
        {mode === "register" && field("confirm", "Confirmă parola", "new-password", passwordType)}

        <label className="flex w-fit items-center gap-2 text-[13px] text-muted">
          <input
            type="checkbox"
            checked={showPassword}
            onChange={(event) => setShowPassword(event.target.checked)}
            className="size-4 accent-primary"
          />
          Arată parola
        </label>

        {submitError && (
          <p role="alert" className="rounded-lg bg-red-50 px-3.5 py-3 text-[13px] text-red-700">
            {submitError}
          </p>
        )}

        <Button
          type="submit"
          className="mt-1 inline-flex w-fit items-center gap-3 px-[18px] font-semibold md:h-11!"
          disabled={pending}
        >
          {pending ? text.pending : text.submit}
          <ArrowRightIcon className="size-4" />
        </Button>

        {mode === "register" && (
          <p className="flex items-center gap-2 text-[11px] text-primary">
            <CircleCheckIcon className="size-4 shrink-0" />
            Ai 4 programări cu reducere în fiecare lună.
          </p>
        )}
      </form>

      <p className="mt-6 text-sm text-muted">
        {text.switchText}{" "}
        <button
          type="button"
          disabled={pending}
          onClick={() => changeMode(mode === "login" ? "register" : "login")}
          className="font-semibold text-primary hover:underline"
        >
          {text.switchAction}
        </button>
      </p>
    </AuthLayout>
  );
}
