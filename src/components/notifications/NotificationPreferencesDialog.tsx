import { useEffect, useState } from "react";
import Modal from "../common/Modal";
import {
  getNotificationPreferences,
  saveNotificationPreferences,
  URGENT_CATEGORY,
  type NotificationPreferences,
} from "../../api/notifications";

// Fereastra „Preferințe” din pagina „Notificări” (KAN-53):
//   - doar e-mailul se alege: comutatorul general și câte o bifă pe fiecare categorie
//     (în pagina „Notificări” apar oricum toate, deci acolo nu e nimic de ales);
//   - incidentele urgente vin mereu și pe e-mail (bifa e blocată, ca pe server).
// Modificările se salvează doar la „Salvează” (PUT /users/me/notification-preferences).

type Props = { open: boolean; onClose: () => void };

/** Numele și explicația fiecărei categorii, grupate ca în taburile paginii. */
const CATEGORY_INFO: Record<string, { label: string; hint: string; group: string }> = {
  booking_confirmation: { label: "Confirmări de rezervare", hint: "Când o rezervare este confirmată sau mutată.", group: "Rezervări și plăți" },
  reminder: { label: "Remindere", hint: "Cu o zi înainte de rezervare, cu linkul de eliberare a locului.", group: "Rezervări și plăți" },
  cancellation: { label: "Anulări", hint: "Când o rezervare este anulată (de tine, de administrator sau din cauza unei închideri).", group: "Rezervări și plăți" },
  payment_receipt: { label: "Chitanțe", hint: "După fiecare plată reușită.", group: "Rezervări și plăți" },
  payment_refund: { label: "Rambursări", hint: "Când o plată îți este returnată.", group: "Rezervări și plăți" },
  payment_expired: { label: "Plăți neefectuate", hint: "Când o rezervare neplătită la timp se eliberează.", group: "Rezervări și plăți" },
  waitlist_offer: { label: "Oferte din lista de așteptare", hint: "Când se eliberează un interval pe care îl aștepți.", group: "Lista de așteptare" },
  university_activity: { label: "Activități USV", hint: "Cursuri și evenimente care ocupă facilitățile.", group: "Campus și incidente" },
  maintenance: { label: "Mentenanță", hint: "Închideri programate ale facilităților.", group: "Campus și incidente" },
  incident_urgent: { label: "Incidente urgente", hint: "Închideri neprevăzute. Vin mereu și pe e-mail.", group: "Campus și incidente" },
  reopening: { label: "Redeschideri", hint: "Când o facilitate închisă se redeschide.", group: "Campus și incidente" },
  report_update: { label: "Sesizările mele", hint: "Când o sesizare trimisă de tine își schimbă starea.", group: "Campus și incidente" },
};

const GROUPS = ["Rezervări și plăți", "Lista de așteptare", "Campus și incidente"];

export default function NotificationPreferencesDialog({ open, onClose }: Props) {
  // Preferințele salvate (de la server) și ciorna din fereastră.
  const [saved, setSaved] = useState<NotificationPreferences | null>(null);
  const [draft, setDraft] = useState<NotificationPreferences | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  // La fiecare deschidere se recitesc preferințele (ciorna pornește de la cele salvate).
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    getNotificationPreferences(controller.signal)
      .then((preferences) => {
        setSaved(preferences);
        setDraft(preferences);
        setLoadError(null);
        setMessage(null);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : "Preferințele nu au putut fi încărcate.");
        }
      });
    return () => controller.abort();
  }, [open]);

  const close = () => {
    if (saving) return;
    setDraft(saved);
    setMessage(null);
    onClose();
  };

  const changed = JSON.stringify(draft) !== JSON.stringify(saved);

  const setCategoryEmail = (category: string, email: boolean) =>
    setDraft((current) =>
      current
        ? { ...current, categories: current.categories.map((row) => (row.category === category ? { ...row, email } : row)) }
        : current,
    );

  const save = async () => {
    if (!draft || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const result = await saveNotificationPreferences(draft);
      setSaved(result);
      setDraft(result);
      setMessage({ text: "Preferințele au fost salvate." });
    } catch (error) {
      setMessage({
        text: error instanceof Error && error.message ? error.message : "Preferințele nu au putut fi salvate.",
        error: true,
      });
    } finally {
      setSaving(false);
    }
  };

  // Categoriile cunoscute, pe grupuri; una nouă de la server apare la final, cu numele ei tehnic.
  const rows = draft?.categories ?? [];
  const grouped = GROUPS.map((group) => ({
    group,
    rows: rows.filter((row) => CATEGORY_INFO[row.category]?.group === group),
  }));
  const others = rows.filter((row) => !CATEGORY_INFO[row.category]);

  const renderRow = (row: { category: string; email: boolean }) => {
    const info = CATEGORY_INFO[row.category];
    const urgent = row.category === URGENT_CATEGORY;
    const emailOn = urgent || (draft?.emailEnabled === true && row.email);
    const id = `pref-${row.category}`;
    return (
      <li key={row.category} className="grid grid-cols-[1fr_72px] items-center gap-2 py-2.5">
        <label htmlFor={id} className="min-w-0">
          <span className="block text-[13px] font-semibold text-heading">{info?.label ?? row.category}</span>
          {info && <span className="block text-[12px] leading-snug text-muted">{info.hint}</span>}
        </label>
        <span className="flex justify-center">
          <input
            id={id}
            type="checkbox"
            checked={emailOn}
            disabled={urgent || !draft?.emailEnabled || saving}
            onChange={(event) => setCategoryEmail(row.category, event.target.checked)}
            aria-label={`${info?.label ?? row.category}: e-mail${urgent ? " (mereu pornit)" : ""}`}
            className="size-4 accent-primary disabled:opacity-60"
          />
        </span>
      </li>
    );
  };

  return (
    <Modal open={open} onClose={close} title="Preferințe de notificare" size="lg">
      {loadError && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {loadError}
        </p>
      )}
      {!draft && !loadError && <p className="text-sm text-muted">Se încarcă preferințele…</p>}

      {draft && (
        <>
          <p className="text-[13px] text-muted">
            Toate notificările apar în pagina „Notificări”. Aici alegi care vin și pe e-mail.
          </p>

          <label className="mt-4 flex items-start gap-3 rounded-xl bg-bg px-4 py-3">
            <input
              type="checkbox"
              checked={draft.emailEnabled}
              disabled={saving}
              onChange={(event) => setDraft({ ...draft, emailEnabled: event.target.checked })}
              className="mt-0.5 size-4 accent-primary"
            />
            <span>
              <span className="block text-[13px] font-semibold text-heading">Primește notificări și pe e-mail</span>
              <span className="block text-[12px] text-muted">
                {draft.emailAddress ? `La adresa ${draft.emailAddress}. ` : ""}
                Oprit, vin pe e-mail doar incidentele urgente.
              </span>
            </span>
          </label>

          <div className="mt-4 grid grid-cols-[1fr_72px] gap-2 border-b border-black/10 pb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
            <span>Categorie</span>
            <span className="text-center">E-mail</span>
          </div>
          {grouped
            .filter((g) => g.rows.length > 0)
            .map((g) => (
              <section key={g.group} className="mt-3">
                <h3 className="text-[11px] font-bold uppercase tracking-wide text-primary">{g.group}</h3>
                <ul className="divide-y divide-black/5">{g.rows.map(renderRow)}</ul>
              </section>
            ))}
          {others.length > 0 && <ul className="mt-3 divide-y divide-black/5">{others.map(renderRow)}</ul>}

          {message && (
            <p
              role={message.error ? "alert" : "status"}
              className={`mt-4 rounded-lg px-3 py-2 text-sm ${message.error ? "bg-red-50 text-red-700" : "bg-[#e6f1ef] text-primary"}`}
            >
              {message.text}
            </p>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={close}
              className="h-10 rounded-lg border border-black/10 bg-white px-4 text-[13px] font-semibold text-heading hover:bg-bg disabled:opacity-50"
            >
              {changed ? "Renunță" : "Închide"}
            </button>
            <button
              type="button"
              disabled={!changed || saving}
              onClick={() => void save()}
              className="h-10 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "Se salvează…" : "Salvează"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
