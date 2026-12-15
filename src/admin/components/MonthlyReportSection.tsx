// Secțiunea „Raportul lunar pe e-mail” din pagina „Rapoarte” (KAN-113).
//
//   - explică trimiterea automată: în prima zi a fiecărei luni, fiecare administrator activ
//     primește pe e-mail raportul lunii trecute (PDF atașat), fără să aleagă asta;
//   - „Trimite-mi acum”: raportul unei luni alese pleacă imediat doar către administratorul
//     curent (POST /admin/reports/monthly/send-now), de ex. pentru verificare;
//   - istoricul trimiterilor programate (GET /admin/reports/monthly): luna, administratorul,
//     starea, momentul trimiterii, încercările și ultima eroare.

import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import {
  DELIVERY_STATUS_LABEL,
  getMonthlyReportHistory,
  sendMonthlyReportNow,
  type DeliveryStatus,
  type MonthlyReportDelivery,
  type MonthlyReportSent,
} from "../api";
import { bucharestParts, formatClock, formatShortDate, todayInBucharest } from "../time";
import { Card, Select, primaryButton, secondaryButton } from "./ActivityForm";

const th = "px-3 py-2.5 text-left text-[10px] font-semibold tracking-wide text-muted uppercase";
const td = "px-3 py-3 text-[13px]";
/** Câte rânduri din istoric se văd înainte de „Arată tot istoricul”. */
const COLLAPSED_ROWS = 8;
/** Câte luni în urmă se pot alege la „Trimite-mi acum”. */
const MONTHS_BACK = 12;

/** Culorile stării unei trimiteri. */
const STATUS_CLASS: Record<DeliveryStatus, string> = {
  queued: "bg-[#eef3f1] text-heading",
  sent: "bg-[#e7f2ef] text-primary",
  delivered: "bg-[#e7f2ef] text-primary",
  retrying: "bg-[#fdf3e2] text-[#9a6412]",
  failed: "bg-[#fcedea] text-[#ac443c]",
};

/** „2026-11” → „noiembrie 2026”. */
function monthName(month: string) {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString("ro-RO", { timeZone: "UTC", month: "long", year: "numeric" });
}

/** Lunile încheiate, de la cea trecută înapoi (luna curentă nu e încă completă). */
function pastMonths(): string[] {
  const [year, month] = todayInBucharest().slice(0, 7).split("-").map(Number);
  return Array.from({ length: MONTHS_BACK }, (_, i) => {
    const total = year * 12 + (month - 1) - (i + 1);
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
  });
}

/** „1 dec. 2026, 07:00”. */
function sentAtLabel(iso: string) {
  return `${formatShortDate(bucharestParts(iso).date)}, ${formatClock(iso)}`;
}

/** Mesajul pentru administrator, după eroarea primită de la server. */
function describeError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
    if (error.status === 404 || error.status === 501) return "Serverul nu oferă încă rapoartele lunare.";
    if (error.code === "EMAIL_NOT_SENT") return `${error.message} Încearcă din nou peste câteva minute.`;
    return error.message;
  }
  return error instanceof Error ? error.message : fallback;
}

export default function MonthlyReportSection({ onUnauthorized }: { onUnauthorized: () => void }) {
  const months = pastMonths();
  const [month, setMonth] = useState(months[0]);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<MonthlyReportSent | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const [reload, setReload] = useState(0);
  const [history, setHistory] = useState<{ key: number; items: MonthlyReportDelivery[] | null; error: string | null } | null>(null);
  const [expanded, setExpanded] = useState(false);

  // Istoricul trimiterilor programate.
  useEffect(() => {
    const controller = new AbortController();
    getMonthlyReportHistory(controller.signal)
      .then((items) => setHistory({ key: reload, items, error: null }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else setHistory({ key: reload, items: null, error: describeError(err, "Istoricul nu a putut fi încărcat.") });
      });
    return () => controller.abort();
  }, [reload, onUnauthorized]);

  /** „Trimite-mi acum”: raportul lunii alese, doar pe adresa administratorului curent. */
  const sendNow = async () => {
    if (sending) return;
    setSending(true);
    setSent(null);
    setSendError(null);
    try {
      setSent(await sendMonthlyReportNow(month));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else setSendError(describeError(err, "Raportul nu a putut fi trimis."));
    } finally {
      setSending(false);
    }
  };

  const loading = !history || history.key !== reload;
  const items = history?.items ?? null;
  const shown = items ? (expanded ? items : items.slice(0, COLLAPSED_ROWS)) : [];
  const failed = items?.filter((d) => d.status === "failed").length ?? 0;

  return (
    <Card className="flex flex-col gap-5 p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg text-heading">Raportul lunar pe e-mail</h2>
        <p className="max-w-[760px] text-xs leading-normal text-muted">
          În prima zi a fiecărei luni, fiecare administrator activ primește automat pe e-mail raportul lunii trecute, cu
          PDF-ul atașat. Dacă trimiterea eșuează, serverul reîncearcă singur de câteva ori.
        </p>
      </div>

      {/* „Trimite-mi acum”: nu schimbă trimiterile programate. */}
      <div className="flex flex-col gap-3 rounded-xl bg-bg p-4">
        <p className="text-[13px] font-semibold text-heading">Trimite-mi acum raportul unei luni</p>
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-56 [&_select]:h-10">
            <Select aria-label="Luna raportului trimis acum" value={month} disabled={sending} onChange={(e) => setMonth(e.target.value)}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthName(m)}
                </option>
              ))}
            </Select>
          </div>
          <button type="button" className={primaryButton} disabled={sending} onClick={() => void sendNow()}>
            {sending ? "Se trimite…" : "Trimite-mi acum"}
          </button>
          <p className="text-xs text-muted">Pleacă doar pe adresa ta; ceilalți administratori nu primesc nimic.</p>
        </div>
        {sent && (
          <p role="status" className="rounded-lg bg-[#e7f2ef] px-4 py-3 text-sm text-primary">
            {sent.delivered
              ? `Raportul pentru ${monthName(sent.month)} a fost trimis la ${sent.sentTo || "adresa ta"}.`
              : `Raportul pentru ${monthName(sent.month)} a fost generat, dar e-mailurile sunt simulate pe server: nu a plecat niciun e-mail${sent.sentTo ? ` către ${sent.sentTo}` : ""}.`}
          </p>
        )}
        {sendError && (
          <p role="alert" className="rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
            {sendError}
          </p>
        )}
      </div>

      {/* Istoricul trimiterilor programate (cele mai noi primele). */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="flex-1 text-[13px] font-semibold text-heading">Trimiterile programate</h3>
          {failed > 0 && (
            <span className="rounded-md bg-[#fcedea] px-2 py-1 text-[11px] font-semibold text-[#ac443c]">
              {failed === 1 ? "1 trimitere eșuată" : `${failed} trimiteri eșuate`}
            </span>
          )}
          <button type="button" className={secondaryButton} disabled={loading} onClick={() => setReload((n) => n + 1)}>
            Reîmprospătează
          </button>
        </div>

        {history?.error && (
          <p role="alert" className="rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
            {history.error}
          </p>
        )}
        {!items && !history?.error && <p className="py-6 text-center text-sm text-muted">Se încarcă istoricul…</p>}
        {items && items.length === 0 && (
          <p className="py-6 text-center text-sm text-muted">
            Nu există încă trimiteri. Primul raport pleacă automat pe 1 ale lunii următoare.
          </p>
        )}
        {items && items.length > 0 && (
          <div className={`overflow-x-auto ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
            <table className="w-full min-w-[760px] border-collapse">
              <thead>
                <tr className="bg-bg">
                  <th className={th}>Luna raportului</th>
                  <th className={th}>Administrator</th>
                  <th className={th}>Stare</th>
                  <th className={th}>Trimis</th>
                  <th className={th}>Încercări</th>
                  <th className={th}>Detalii</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={`${d.month}-${d.adminId}`} className="border-b border-[#dde5e2] last:border-0">
                    <td className={`${td} font-semibold text-heading capitalize`}>{monthName(d.month)}</td>
                    <td className={`${td} text-heading`}>{d.adminName}</td>
                    <td className={td}>
                      <span className={`inline-block rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${STATUS_CLASS[d.status]}`}>
                        {DELIVERY_STATUS_LABEL[d.status]}
                      </span>
                    </td>
                    <td className={`${td} whitespace-nowrap text-heading`}>{d.sentAt ? sentAtLabel(d.sentAt) : "—"}</td>
                    <td className={`${td} text-heading`}>{d.attempts}</td>
                    <td className={`${td} text-xs ${d.lastError ? "text-[#ac443c]" : "text-muted"}`}>{d.lastError ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {items && items.length > COLLAPSED_ROWS && (
          <button type="button" className={`${secondaryButton} self-start`} onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Arată mai puțin" : `Arată tot istoricul (${items.length})`}
          </button>
        )}
      </div>
    </Card>
  );
}
