import { useEffect, useState, type FormEvent } from "react";
import { getProfile, NAME_MAX, updateProfile, type Profile } from "../api/profile";
import { useAuth } from "../context/useAuth";

// Pagina „Profilul meu” (/profil): datele contului (GET /users/me) și schimbarea
// prenumelui și a numelui (PATCH /users/me). E-mailul și rolul se văd, dar nu se pot
// schimba de aici. După salvare, numele nou apare imediat în meniu și în bara de sus.

const ROLE_LABEL: Record<string, string> = {
  student: "Student USV",
  professor: "Cadru didactic USV",
  external: "Public extern",
  guest: "Public extern",
};

const inputClass =
  "mt-1.5 h-11 w-full rounded-lg border border-black/15 bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

export default function ProfilePage() {
  const { updateUserName } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Ciorna din formular; până la prima modificare arată valorile salvate.
  const [draft, setDraft] = useState<{ firstName: string; lastName: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getProfile(controller.signal)
      .then(setProfile)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLoadError(err instanceof Error ? err.message : "Profilul nu a putut fi încărcat.");
      });
    return () => controller.abort();
  }, []);

  const form = draft ?? { firstName: profile?.firstName ?? "", lastName: profile?.lastName ?? "" };
  const first = form.firstName.trim();
  const last = form.lastName.trim();
  const changed = profile !== null && (first !== profile.firstName || last !== profile.lastName);
  const valid = first.length > 0 && last.length > 0 && first.length <= NAME_MAX && last.length <= NAME_MAX;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!changed || !valid || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const saved = await updateProfile(first, last);
      setProfile(saved);
      setDraft(null);
      updateUserName(saved.name || `${saved.firstName} ${saved.lastName}`);
      setMessage({ text: "Numele a fost actualizat." });
    } catch (err) {
      setMessage({ text: err instanceof Error && err.message ? err.message : "Profilul nu a putut fi salvat.", error: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-[640px]">
      <p className="text-[11px] font-bold uppercase tracking-wide text-primary">Contul tău</p>
      <h1 className="mt-2 text-[38px] leading-tight font-normal tracking-tight text-heading">Profilul meu</h1>
      <p className="mt-2 text-[15px] text-muted">Numele apare pe rezervări, chitanțe și în mesajele către administrator.</p>

      <section className="mt-7 rounded-2xl border border-black/10 bg-white p-6">
        {loadError && (
          <p role="alert" className="text-sm text-red-700">
            {loadError}
          </p>
        )}
        {!profile && !loadError && <p className="text-sm text-muted">Se încarcă profilul…</p>}
        {profile && (
          <form onSubmit={(event) => void save(event)}>
            <dl className="grid gap-4 rounded-xl bg-bg p-4 text-[13px] sm:grid-cols-2">
              <div>
                <dt className="text-muted">E-mail</dt>
                <dd className="mt-0.5 break-all font-semibold text-heading">{profile.email ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted">Tip de cont</dt>
                <dd className="mt-0.5 font-semibold text-heading">{ROLE_LABEL[profile.role] ?? profile.role}</dd>
              </div>
            </dl>
            <p className="mt-2 text-[12px] text-muted">E-mailul și tipul contului vin din contul USV și nu se pot schimba aici.</p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-[13px] font-semibold text-heading">
                Prenume
                <input
                  value={form.firstName}
                  maxLength={NAME_MAX}
                  disabled={saving}
                  autoComplete="given-name"
                  onChange={(event) => setDraft({ ...form, firstName: event.target.value })}
                  className={inputClass}
                />
              </label>
              <label className="text-[13px] font-semibold text-heading">
                Nume
                <input
                  value={form.lastName}
                  maxLength={NAME_MAX}
                  disabled={saving}
                  autoComplete="family-name"
                  onChange={(event) => setDraft({ ...form, lastName: event.target.value })}
                  className={inputClass}
                />
              </label>
            </div>
            {(!first || !last) && <p className="mt-2 text-[12px] text-red-700">Prenumele și numele nu pot fi goale.</p>}

            {message && (
              <p
                role={message.error ? "alert" : "status"}
                className={`mt-4 rounded-lg px-3 py-2 text-sm ${message.error ? "bg-red-50 text-red-700" : "bg-[#e6f1ef] text-primary"}`}
              >
                {message.text}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              {changed && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setDraft(null);
                    setMessage(null);
                  }}
                  className="h-10 rounded-lg border border-black/10 bg-white px-4 text-[13px] font-semibold text-heading hover:bg-bg disabled:opacity-50"
                >
                  Renunță
                </button>
              )}
              <button
                type="submit"
                disabled={!changed || !valid || saving}
                className="h-10 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {saving ? "Se salvează…" : "Salvează"}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
