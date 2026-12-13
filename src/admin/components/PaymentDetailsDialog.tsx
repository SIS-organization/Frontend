// Fereastra „Plata” (vederea de administrator), deschisă din pagina „Rezervări”
// (butonul „Plată” din coloana „Acțiune”) sau din „Detaliile rezervării”.
//
// Datele vin din GET /admin/payments/{paymentId}:
//   - suma și tariful, starea, titularul, rezervarea (cod, facilitate, interval);
//   - cardul (doar marca și ultimele 4 cifre), numărul chitanței, încercările, termenul de plată;
//   - rambursările și istoricul plății din jurnal.
// „Rambursează integral” (POST /admin/payments/{paymentId}/refund) apare doar la o plată
// încasată: motivul e obligatoriu (3–300 de caractere), rezervarea NU se anulează, iar
// titularul este anunțat. Cât rulează cererea, fereastra nu se poate închide.

import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import {
  REFUND_REASON_MAX,
  REFUND_REASON_MIN,
  getAdminPayment,
  refundAdminPayment,
  type PaymentDetails,
} from "../api";
import { CANCELLED_BY_LABEL, PAYMENT_STATUS, PRICE_TIER_LABEL, REFUND_STATUS_LABEL, ROLE_LABEL, lei } from "../bookingText";
import { bucharestParts, formatClock, formatDayMonth, formatDayMonthYear, formatTimeRange } from "../time";
import AdminDialog from "./AdminDialog";

/** „26 noiembrie · 14:32” pentru un moment ISO. */
function momentLabel(iso: string) {
  return `${formatDayMonth(bucharestParts(iso).date)} · ${formatClock(iso)}`;
}

/** „visa” → „Visa”. */
function brandLabel(brand: string | null) {
  if (!brand) return "Card";
  return brand.charAt(0).toUpperCase() + brand.slice(1);
}

/** Mesajul pentru administrator, după eroarea primită de la server. */
function describeError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
    if (error.status === 404) return "Plata nu există.";
    if (error.status === 501) return "Serverul nu oferă încă detaliile plăților.";
    if (error.code === "PAYMENT_NOT_REFUNDABLE") return "Plata nu mai poate fi rambursată (nu este încasată sau a fost deja rambursată).";
    return error.message;
  }
  return error instanceof Error ? error.message : fallback;
}

export default function PaymentDetailsDialog(props: {
  /** Plata afișată. */
  paymentId: string;
  onClose: () => void;
  /** Sesiune expirată (401): pagina părinte face delogarea. */
  onUnauthorized: () => void;
  /** După o rambursare reușită: pagina părinte își reîncarcă lista. */
  onRefunded?: () => void;
}) {
  const { paymentId, onClose, onUnauthorized, onRefunded } = props;
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ key: string; data: PaymentDetails | null; error: string | null } | null>(null);
  const [refunding, setRefunding] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const key = `${paymentId}|${reload}`;
  // Detaliile, la deschidere și după rambursare.
  useEffect(() => {
    const controller = new AbortController();
    getAdminPayment(paymentId, controller.signal)
      .then((data) => setResult({ key, data, error: null }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else setResult({ key, data: null, error: describeError(err, "Plata nu a putut fi încărcată.") });
      });
    return () => controller.abort();
  }, [paymentId, key, onUnauthorized]);

  const current = result && result.key === key ? result : null;
  // Cât se reîncarcă după rambursare, rămân vizibile datele anterioare.
  const payment = (current ?? result)?.data ?? null;
  const trimmed = reason.trim();
  const validReason = trimmed.length >= REFUND_REASON_MIN && trimmed.length <= REFUND_REASON_MAX;

  /** „Rambursează integral”: cererea, apoi datele noi ale plății. */
  const refund = async () => {
    if (!payment || !validReason || busy) return;
    setBusy(true);
    setRefundError(null);
    try {
      await refundAdminPayment(payment.id, trimmed);
      setRefunding(false);
      setReason("");
      setNotice(`Plata de ${lei(payment.amount)} a fost rambursată integral. Titularul a fost anunțat.`);
      setReload((n) => n + 1);
      onRefunded?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else setRefundError(describeError(err, "Rambursarea nu a reușit."));
    } finally {
      setBusy(false);
    }
  };

  const status = payment ? PAYMENT_STATUS[payment.status] : null;

  return (
    <AdminDialog
      title="Plata"
      width={680}
      locked={busy}
      onClose={onClose}
      subtitle={
        payment &&
        status && (
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
            {payment.receiptNumber ?? "Fără chitanță"}
            {payment.bookingCode && ` · ${payment.bookingCode}`}
            <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${status.tone}`}>{status.label}</span>
          </p>
        )
      }
    >
      {!payment && !current?.error && <p className="text-sm text-muted">Se încarcă plata…</p>}
      {current?.error && (
        <p role="alert" className="rounded-lg bg-[#fcedea] px-3 py-2 text-sm text-[#ac443c]">
          {current.error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-[#e7f2ef] px-3 py-2 text-sm text-primary">
          {notice}
        </p>
      )}

      {payment && (
        <>
          {/* Suma, în evidență. */}
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl bg-bg p-4">
            <div className="flex flex-col gap-0.5">
              <p className="text-xs font-semibold text-muted">Sumă</p>
              <p className="text-[28px] leading-none text-primary">{lei(payment.amount)}</p>
              {payment.priceTier && <p className="text-xs text-muted">Tarif: {PRICE_TIER_LABEL[payment.priceTier]}</p>}
            </div>
            {payment.refundedAmount !== null && payment.refundedAmount > 0 && (
              <div className="flex flex-col gap-0.5 text-right">
                <p className="text-xs font-semibold text-muted">Rambursat</p>
                <p className="text-lg text-heading">{lei(payment.refundedAmount)}</p>
              </div>
            )}
          </div>

          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {(
              [
                ["Titular", `${payment.userName ?? "—"}${payment.userRole ? ` · ${ROLE_LABEL[payment.userRole] ?? payment.userRole}` : ""}`],
                ["Facilitate", payment.facilityName ?? "—"],
                [
                  "Rezervare",
                  payment.startTime && payment.endTime
                    ? `${formatDayMonthYear(bucharestParts(payment.startTime).date)} · ${formatTimeRange(payment.startTime, payment.endTime)}`
                    : "—",
                ],
                ["Metodă", payment.card ? `${brandLabel(payment.card.brand)} •••• ${payment.card.last4 ?? "????"}` : "Card"],
                ["Plătită", payment.paidAt ? momentLabel(payment.paidAt) : "—"],
                ["Creată", payment.createdAt ? momentLabel(payment.createdAt) : "—"],
                ["Încercări de plată", String(payment.attempts)],
                [
                  "Termen de plată",
                  payment.status === "pending" && payment.expiresAt ? momentLabel(payment.expiresAt) : "—",
                ],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="text-xs font-semibold text-muted">{label}</dt>
                <dd className="text-sm text-heading">{value}</dd>
              </div>
            ))}
          </dl>

          {payment.failureMessage && (
            <p className="rounded-lg bg-[#fcedea] px-3 py-2 text-[13px] text-[#ac443c]">Ultima încercare: {payment.failureMessage}</p>
          )}

          {/* Rambursările. */}
          {payment.refunds.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-heading">Rambursări</h3>
              <ul className="flex flex-col gap-2">
                {payment.refunds.map((r) => (
                  <li key={r.id} className="flex flex-col gap-0.5 rounded-lg border border-[#dde5e2] px-3 py-2 text-[13px]">
                    <span className="font-semibold text-heading">
                      {lei(r.amount)} · {REFUND_STATUS_LABEL[r.status]}
                      {r.initiatedBy && <span className="font-normal text-muted"> · inițiată {CANCELLED_BY_LABEL[r.initiatedBy]}</span>}
                    </span>
                    {r.reason && <span className="text-muted">Motiv: {r.reason}</span>}
                    {(r.completedAt ?? r.createdAt) && (
                      <span className="text-xs text-muted">{momentLabel((r.completedAt ?? r.createdAt)!)}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Istoricul din jurnal. */}
          {payment.history.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-heading">Istoric</h3>
              <ol className="flex flex-col gap-2 border-l-2 border-[#dde5e2] pl-4">
                {payment.history.map((e) => (
                  <li key={e.id} className="flex flex-col gap-0.5 text-[13px]">
                    <span className="text-xs text-muted">
                      {momentLabel(e.occurredAt)}
                      {e.actorName && ` · ${e.actorName}`}
                    </span>
                    <span className="text-heading">{e.title ?? "Eveniment"}</span>
                    {e.description && <span className="text-xs text-muted">{e.description}</span>}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* Rambursarea manuală: doar la o plată încasată. */}
          {payment.status === "succeeded" &&
            (refunding ? (
              <form
                noValidate
                className="flex flex-col gap-3 rounded-xl border border-[#f0c9c3] p-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void refund();
                }}
              >
                <p className="text-[13px] text-heading">
                  Se rambursează integral <strong>{lei(payment.amount)}</strong> pe cardul folosit. Rezervarea rămâne activă;
                  pentru a elibera și intervalul, anulează rezervarea (rambursarea se face atunci automat).
                </p>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="refund-reason" className="text-xs font-semibold text-muted">
                    Motivul rambursării (trimis titularului și păstrat în jurnal)
                  </label>
                  <textarea
                    id="refund-reason"
                    rows={3}
                    value={reason}
                    maxLength={REFUND_REASON_MAX}
                    disabled={busy}
                    placeholder="Ex.: Instalația de încălzire a bazinului nu a funcționat în intervalul rezervat."
                    onChange={(e) => {
                      setReason(e.target.value);
                      setRefundError(null);
                    }}
                    className="w-full resize-none rounded-lg border border-[#dde5e2] bg-white px-3 py-2 text-sm text-heading outline-none focus:border-primary disabled:bg-bg"
                  />
                  <p className="flex justify-between text-xs text-muted">
                    <span>{trimmed.length > 0 && !validReason ? `Cel puțin ${REFUND_REASON_MIN} caractere.` : ""}</span>
                    <span>
                      {reason.length}/{REFUND_REASON_MAX}
                    </span>
                  </p>
                </div>
                {refundError && (
                  <p role="alert" className="rounded-lg bg-[#fcedea] px-3 py-2 text-sm text-[#ac443c]">
                    {refundError}
                  </p>
                )}
                <div className="flex flex-wrap gap-3">
                  <button
                    type="submit"
                    disabled={!validReason || busy}
                    className="flex h-10 items-center rounded-lg bg-[#ac443c] px-5 text-[13px] font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy ? "Se rambursează…" : `Rambursează ${lei(payment.amount)}`}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRefunding(false);
                      setRefundError(null);
                    }}
                    className="flex h-10 items-center rounded-lg border border-[#dde5e2] bg-white px-4 text-[13px] font-semibold text-heading hover:bg-bg disabled:opacity-50"
                  >
                    Renunță
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setNotice(null);
                  setRefunding(true);
                }}
                className="self-start rounded-lg border border-[#f0c9c3] bg-white px-4 py-2 text-[13px] font-semibold text-[#ac443c] hover:bg-[#fcedea]"
              >
                Rambursează integral
              </button>
            ))}
        </>
      )}
    </AdminDialog>
  );
}
