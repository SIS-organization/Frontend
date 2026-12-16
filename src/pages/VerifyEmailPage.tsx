import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { verifyExternalEmail } from "../api/auth";

type VerificationState =
  | { status: "loading" }
  | { status: "success" }
  | { status: "error"; message: string };

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const [verification, setVerification] = useState<VerificationState>({
    status: "loading",
  });
  const displayedVerification: VerificationState = token
    ? verification
    : {
        status: "error",
        message: "Linkul de verificare nu conține un token valid.",
      };

  useEffect(() => {
    let active = true;
    if (!token) return;

    verifyExternalEmail(token)
      .then(() => {
        if (active) setVerification({ status: "success" });
      })
      .catch((error: unknown) => {
        if (active) {
          setVerification({
            status: "error",
            message:
              error instanceof Error
                ? error.message
                : "Adresa de e-mail nu a putut fi verificată.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [token]);

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5">
      <h1 className="text-2xl font-bold text-heading">Verificarea e-mailului</h1>
      {displayedVerification.status === "loading" ? (
        <p className="mt-4 text-sm text-muted">Se verifică linkul…</p>
      ) : displayedVerification.status === "success" ? (
        <>
          <p className="mt-4 text-sm text-muted">
            Adresa a fost verificată. Te poți autentifica în contul public extern.
          </p>
          <Link to="/login" className="mt-5 w-fit text-primary underline">
            Mergi la autentificare
          </Link>
        </>
      ) : (
        <>
          <p role="alert" className="mt-4 text-sm text-red-700">
            {displayedVerification.message}
          </p>
          <Link to="/login" className="mt-5 w-fit text-primary underline">
            Înapoi la autentificare
          </Link>
        </>
      )}
    </main>
  );
}
