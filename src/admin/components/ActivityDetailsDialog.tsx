// Fereastra „Detaliile activității” (vederea de administrator).
// Se deschide din orar („Vezi detaliile activității”), la fel ca „Detaliile rezervării”.
// Datele vin din GET /admin/activities/{activityId}.
//
// Fereastra în sine (fundal, Escape, focus, derulare blocată) e AdminDialog.
// Textele de la server sunt afișate ca text simplu (fără HTML).

import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { ACTIVITY_TYPE_LABEL, getActivity, type Activity } from "../api";
import AdminDialog from "./AdminDialog";
import { bucharestParts, formatDayMonth, formatDayMonthYear, formatTimeRange } from "../time";

/** Mesajul pentru administrator, după eroarea primită de la server. */
function describeError(error: unknown) {
  if (error instanceof ApiError && error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
  if (error instanceof ApiError && error.status === 404) return "Activitatea nu există sau a fost ștearsă.";
  if (error instanceof ApiError && error.status === 501) return "Serverul nu oferă încă detaliile activităților.";
  return error instanceof Error ? error.message : "Detaliile nu au putut fi încărcate.";
}

/** „Săptămânal, până la 18 decembrie” / „Fără repetare”. */
function recurrenceLabel(activity: Activity) {
  if (activity.recurrence.frequency !== "weekly") return "Fără repetare";
  return activity.recurrence.until ? `Săptămânal, până la ${formatDayMonth(activity.recurrence.until)}` : "Săptămânal";
}

export default function ActivityDetailsDialog(props: {
  /** Activitatea afișată; null = fereastra e închisă. */
  activityId: string | null;
  /** Numele facilității (din orar), ca să nu mai cerem lista facilităților. */
  facilityName: string;
  onClose: () => void;
  /** Sesiune expirată (401): pagina părinte face delogarea. */
  onUnauthorized: () => void;
}) {
  const { activityId, facilityName, onClose, onUnauthorized } = props;
  const [result, setResult] = useState<{ id: string; data: Activity | null; error: string | null } | null>(null);

  // Încărcăm detaliile la fiecare deschidere; cererea se anulează dacă fereastra se închide.
  useEffect(() => {
    if (!activityId) return;
    const controller = new AbortController();
    getActivity(activityId, controller.signal)
      .then((data) => setResult({ id: activityId, data, error: null }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else setResult({ id: activityId, data: null, error: describeError(err) });
      });
    return () => controller.abort();
  }, [activityId, onUnauthorized]);

  if (!activityId) return null;
  const current = result && result.id === activityId ? result : null;
  const activity = current?.data ?? null;
  const cancelled = activity?.status === "cancelled";

  return (
    <AdminDialog
      title="Detaliile activității"
      onClose={onClose}
      subtitle={
        activity && (
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
            {activity.code ?? ACTIVITY_TYPE_LABEL[activity.type]}
            <span
              className={`rounded-md px-2 py-0.5 text-xs font-semibold ${cancelled ? "bg-[#fcedea] text-[#ac443c]" : "bg-[#e7f2ef] text-primary"}`}
            >
              {cancelled ? "Anulată" : "Publicată"}
            </span>
          </p>
        )
      }
    >
      {!current && <p className="text-sm text-muted">Se încarcă detaliile…</p>}
      {current?.error && (
        <p role="alert" className="rounded-lg bg-[#fcedea] px-3 py-2 text-sm text-[#ac443c]">
          {current.error}
        </p>
      )}

      {activity && (
        <>
          {/* Datele principale ale activității. */}
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {(
              [
                ["Denumire", activity.name],
                ["Tip de activitate", ACTIVITY_TYPE_LABEL[activity.type]],
                ["Facilitate", facilityName || "—"],
                ["Organizator / responsabil", activity.organizer || "—"],
                ["Data", formatDayMonthYear(bucharestParts(activity.startTime).date)],
                ["Interval", formatTimeRange(activity.startTime, activity.endTime)],
                ["Repetare", recurrenceLabel(activity)],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="text-xs font-semibold text-muted">{label}</dt>
                <dd className="text-sm text-heading">{value}</dd>
              </div>
            ))}
          </dl>

          {activity.calendarMessage && (
            <section className="flex flex-col gap-1 rounded-xl bg-bg p-4">
              <h3 className="text-sm font-semibold text-heading">Mesaj vizibil în calendar</h3>
              <p className="text-[13px] text-muted">{activity.calendarMessage}</p>
            </section>
          )}
        </>
      )}
    </AdminDialog>
  );
}
