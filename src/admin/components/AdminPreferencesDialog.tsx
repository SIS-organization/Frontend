// Fereastra „Preferințe” a contului de administrator (KAN-83), deschisă din meniul
// contului (săgeata din dreapta sus), deasupra paginii curente.
//
//   - „Notificări în platformă”: dacă administratorul primește notificările din clopoțel
//     (sesizări noi, alerte care nu au putut fi livrate). Nu există notificări pe e-mail;
//   - datele vin din GET /admin/me/preferences și se salvează cu PUT;
//   - „Salvează” e activ doar dacă s-a schimbat ceva; schimbarea apare în jurnal.
// Cât se salvează, fereastra nu se poate închide (ca să nu pierdem răspunsul).

import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { getAdminPreferences, saveAdminPreferences, type AdminPreferences } from "../api";
import { primaryButton, secondaryButton } from "./ActivityForm";
import AdminDialog from "./AdminDialog";

/** Opțiunile, în ordinea din formular, cu textul și explicația fiecăreia. */
const OPTIONS: { key: keyof AdminPreferences; title: string; description: string }[] = [
  {
    key: "inAppNotifications",
    title: "Notificări în platformă",
    description:
      "Primești în clopoțelul din dreapta sus sesizările noi trimise de utilizatori și alertele care nu au putut fi livrate.",
  },
];

/** Mesajul pentru administrator, după eroarea primită de la server. */
function describeError(error: unknown, fallback: string) {
  if (error instanceof ApiError && error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
  if (error instanceof ApiError && (error.status === 404 || error.status === 501)) return "Serverul nu oferă încă preferințele.";
  return error instanceof Error ? error.message : fallback;
}

/** Un comutator accesibil (role="switch"), cu textul alăturat drept etichetă. */
function Toggle(props: { id: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  const { id, checked, disabled, onChange } = props;
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${checked ? "bg-primary" : "bg-[#cfd8d5]"}`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : ""}`}
      />
    </button>
  );
}

export default function AdminPreferencesDialog(props: { onClose: () => void; onUnauthorized: () => void }) {
  const { onClose, onUnauthorized } = props;
  // `saved` = ce e pe server; `draft` = ce a ales administratorul în fereastră.
  const [saved, setSaved] = useState<AdminPreferences | null>(null);
  const [draft, setDraft] = useState<AdminPreferences | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getAdminPreferences(controller.signal)
      .then((data) => {
        setSaved(data);
        setDraft(data);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else setLoadError(describeError(err, "Preferințele nu au putut fi încărcate."));
      });
    return () => controller.abort();
  }, [onUnauthorized]);

  const changed = saved !== null && draft !== null && OPTIONS.some(({ key }) => saved[key] !== draft[key]);

  /** „Salvează”: trimite toate cele trei opțiuni și păstrează răspunsul serverului. */
  const save = async () => {
    if (!draft || !changed || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const result = await saveAdminPreferences(draft);
      setSaved(result);
      setDraft(result);
      setNotice("Preferințele au fost salvate.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else setError(describeError(err, "Preferințele nu au putut fi salvate."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminDialog
      title="Preferințe"
      subtitle={<p className="text-xs text-muted">Notificările pentru administratori apar doar în aplicație.</p>}
      width={560}
      locked={saving}
      onClose={onClose}
    >
      {loadError && (
        <p role="alert" className="rounded-lg bg-[#fcedea] px-3 py-2 text-sm text-[#ac443c]">
          {loadError}
        </p>
      )}
      {!draft && !loadError && <p className="text-sm text-muted">Se încarcă preferințele…</p>}

      {draft && (
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <ul className="flex flex-col divide-y divide-[#eef3f1] rounded-xl border border-[#dde5e2]">
            {OPTIONS.map(({ key, title, description }) => (
              <li key={key} className="flex items-start justify-between gap-4 p-4">
                <label htmlFor={`pref-${key}`} className="flex cursor-pointer flex-col gap-0.5">
                  <span className="text-sm font-semibold text-heading">{title}</span>
                  <span className="text-xs leading-normal text-muted">{description}</span>
                </label>
                <Toggle
                  id={`pref-${key}`}
                  checked={draft[key]}
                  disabled={saving}
                  onChange={(value) => {
                    setDraft((current) => (current ? { ...current, [key]: value } : current));
                    setNotice(null);
                  }}
                />
              </li>
            ))}
          </ul>

          {notice && (
            <p role="status" className="rounded-lg bg-[#e7f2ef] px-3 py-2 text-sm text-primary">
              {notice}
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-[#fcedea] px-3 py-2 text-sm text-[#ac443c]">
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-3 border-t border-[#dde5e2] pt-4">
            <button type="button" className={secondaryButton} disabled={saving} onClick={onClose}>
              {changed ? "Renunță" : "Închide"}
            </button>
            <button type="submit" className={primaryButton} disabled={!changed || saving}>
              {saving ? "Se salvează…" : "Salvează"}
            </button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
