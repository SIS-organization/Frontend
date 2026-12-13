// Fereastra unei sesizări (pagina „Sesizări”, /admin/sesizari).
//
//   - codul, starea, facilitatea, autorul (nume, rol, e-mail), momentele (trimisă, actualizată, rezolvată);
//   - descrierea completă și fotografia atașată (GET /facility-reports/{id}/photo, cu autentificare:
//     imaginea se descarcă și se afișează dintr-o adresă locală `blob:`, eliberată la închidere);
//   - „Răspuns pentru autor” (cel mult 500 de caractere; gol = șters), văzut de autor în aplicație;
//   - butoanele de stare permise de server: Nouă → „Preia în lucru” / „Marchează rezolvată”;
//     În lucru → „Marchează rezolvată”; Rezolvată → „Redeschide”. Fiecare trimite și răspunsul.
// PATCH /admin/facility-reports/{id}: la o stare nouă, autorul primește notificare în aplicație și pe e-mail.

import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import {
  REPORT_NOTE_MAX,
  REPORT_TRANSITIONS,
  getFacilityReportPhoto,
  updateFacilityReport,
  type FacilityReport,
  type ReportStatus,
} from "../api";
import { ROLE_LABEL } from "../bookingText";
import { REPORT_STATUS } from "../reportText";
import { bucharestParts, formatClock, formatDayMonth } from "../time";
import AdminDialog from "./AdminDialog";

/** Textul butonului care duce sesizarea în starea dată. */
const ACTION_LABEL: Record<ReportStatus, string> = {
  new: "Marchează nouă",
  in_progress: "Preia în lucru",
  resolved: "Marchează rezolvată",
};

/** „26 noiembrie · 14:32” pentru un moment ISO. */
function momentLabel(iso: string) {
  return `${formatDayMonth(bucharestParts(iso).date)} · ${formatClock(iso)}`;
}

/** Mesajul pentru administrator, după eroarea primită de la server. */
function describeError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
    if (error.status === 404) return "Sesizarea nu mai există.";
    if (error.code === "INVALID_STATUS_TRANSITION" || error.code === "REPORT_STATUS_UNCHANGED") {
      return `${error.message} Starea s-a schimbat între timp: închide fereastra și redeschide sesizarea.`;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : "Sesizarea nu a putut fi actualizată.";
}

/** Fotografia sesizării: se descarcă la deschidere, iar adresa locală se eliberează la închidere. */
function ReportPhoto({ reportId, onUnauthorized }: { reportId: string; onUnauthorized: () => void }) {
  const [state, setState] = useState<{ url: string | null; error: string | null }>({ url: null, error: null });

  useEffect(() => {
    const controller = new AbortController();
    let url: string | null = null;
    getFacilityReportPhoto(reportId, controller.signal)
      .then((blob) => {
        url = URL.createObjectURL(blob);
        setState({ url, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else setState({ url: null, error: err instanceof Error ? err.message : "Fotografia nu a putut fi încărcată." });
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [reportId, onUnauthorized]);

  if (state.error) return <p className="text-xs text-[#ac443c]">{state.error}</p>;
  if (!state.url) return <p className="text-xs text-muted">Se încarcă fotografia…</p>;
  return (
    <a href={state.url} target="_blank" rel="noopener noreferrer" className="block w-fit" title="Deschide fotografia la dimensiunea reală">
      <img
        src={state.url}
        alt="Fotografia atașată sesizării"
        className="max-h-72 max-w-full rounded-lg border border-[#dde5e2] object-contain"
      />
    </a>
  );
}

export default function FacilityReportDialog(props: {
  report: FacilityReport;
  onClose: () => void;
  /** După o modificare reușită: sesizarea primită de la server. */
  onUpdated: (report: FacilityReport, statusChanged: boolean) => void;
  onUnauthorized: () => void;
}) {
  const { report, onClose, onUpdated, onUnauthorized } = props;
  const [note, setNote] = useState(report.adminNote ?? "");
  const [busy, setBusy] = useState<ReportStatus | "note" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const noteChanged = note.trim() !== (report.adminNote ?? "");
  const status = REPORT_STATUS[report.status];

  /** Trimite starea nouă (dacă există) și răspunsul (dacă s-a schimbat). */
  const submit = async (nextStatus: ReportStatus | null) => {
    if (busy) return;
    setBusy(nextStatus ?? "note");
    setError(null);
    try {
      const updated = await updateFacilityReport(report.id, {
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(noteChanged ? { adminNote: note } : {}),
      });
      onUpdated(updated, nextStatus !== null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else setError(describeError(err));
      setBusy(null);
    }
  };

  return (
    <AdminDialog
      title={`Sesizarea ${report.code}`}
      width={700}
      locked={busy !== null}
      onClose={onClose}
      subtitle={
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
          {report.facilityName}
          <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${status.tone}`}>{status.label}</span>
        </p>
      }
    >
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        {(
          [
            ["Autor", report.reporter ? `${report.reporter.name}${report.reporter.role ? ` · ${ROLE_LABEL[report.reporter.role] ?? report.reporter.role}` : ""}` : "—"],
            ["E-mail", report.reporter?.email ?? "—"],
            ["Trimisă", momentLabel(report.createdAt)],
            ["Ultima actualizare", report.updatedAt ? momentLabel(report.updatedAt) : "—"],
            ...(report.resolvedAt ? [["Rezolvată", momentLabel(report.resolvedAt)] as const] : []),
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex flex-col gap-0.5">
            <dt className="text-xs font-semibold text-muted">{label}</dt>
            <dd className="text-sm break-words text-heading">{value}</dd>
          </div>
        ))}
      </dl>

      {/* Descrierea (textul autorului, afișat ca text simplu, cu rândurile lui). */}
      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold text-heading">Descriere</h3>
        <p className="rounded-xl bg-bg p-4 text-sm leading-relaxed whitespace-pre-line text-heading">{report.description}</p>
      </section>

      {report.hasPhoto && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-sm font-semibold text-heading">Fotografie</h3>
          <ReportPhoto reportId={report.id} onUnauthorized={onUnauthorized} />
        </section>
      )}

      <section className="flex flex-col gap-1.5">
        <label htmlFor="report-note" className="text-sm font-semibold text-heading">
          Răspuns pentru autor
        </label>
        <p className="text-xs text-muted">
          Autorul îl vede la sesizarea lui. La o schimbare de stare primește și o notificare în aplicație și pe e-mail.
        </p>
        <textarea
          id="report-note"
          rows={3}
          value={note}
          maxLength={REPORT_NOTE_MAX}
          disabled={busy !== null}
          placeholder="Ex.: Am anunțat echipa tehnică; reflectorul va fi înlocuit până vineri."
          onChange={(e) => {
            setNote(e.target.value);
            setError(null);
          }}
          className="w-full resize-y rounded-lg border border-[#dde5e2] bg-white px-3 py-2 text-sm text-heading outline-none focus:border-primary disabled:bg-bg"
        />
        <p className="text-right text-xs text-muted">
          {note.length}/{REPORT_NOTE_MAX}
        </p>
      </section>

      {error && (
        <p role="alert" className="rounded-lg bg-[#fcedea] px-3 py-2 text-sm text-[#ac443c]">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-[#dde5e2] pt-4">
        {REPORT_TRANSITIONS[report.status].map((next) => (
          <button
            key={next}
            type="button"
            disabled={busy !== null}
            onClick={() => void submit(next)}
            className={`flex h-10 items-center rounded-lg px-5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
              next === "resolved" ? "bg-primary text-white hover:opacity-90" : "border border-[#dde5e2] bg-white text-heading hover:bg-bg"
            }`}
          >
            {busy === next ? "Se salvează…" : report.status === "resolved" ? "Redeschide (în lucru)" : ACTION_LABEL[next]}
          </button>
        ))}
        <button
          type="button"
          disabled={busy !== null || !noteChanged}
          onClick={() => void submit(null)}
          className="flex h-10 items-center rounded-lg border border-[#dde5e2] bg-white px-4 text-[13px] font-semibold text-heading hover:bg-bg disabled:opacity-50"
        >
          {busy === "note" ? "Se salvează…" : "Salvează doar răspunsul"}
        </button>
      </div>
    </AdminDialog>
  );
}
