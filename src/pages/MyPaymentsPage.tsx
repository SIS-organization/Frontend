import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import ReceiptButton from "../components/booking/ReceiptButton";
import {
  formatLei,
  getMyPayments,
  hasReceipt,
  type Payment,
  type PaymentStatus,
} from "../api/payments";

// Pagina „Plățile mele” (KAN-95): istoricul plăților utilizatorului (GET /payments),
// cu filtrul după stare și descărcarea chitanței PDF (GET /payments/{id}/receipt).
// Chitanța există doar pentru plățile încasate (și cele rambursate ulterior).

const TIMEZONE = "Europe/Bucharest";

const FILTERS: Array<{ key: PaymentStatus | null; label: string }> = [
  { key: null, label: "Toate" },
  { key: "succeeded", label: "Încasate" },
  { key: "refunded", label: "Rambursate" },
  { key: "pending", label: "În așteptare" },
  { key: "failed", label: "Refuzate" },
];

const STATUS: Record<PaymentStatus, { label: string; className: string }> = {
  succeeded: { label: "Plătită", className: "bg-[#e3f0ee] text-primary" },
  refunded: { label: "Rambursată", className: "bg-black/5 text-heading" },
  pending: { label: "Așteaptă plata", className: "bg-amber-50 text-amber-900" },
  failed: { label: "Card refuzat", className: "bg-red-50 text-red-700" },
  expired: { label: "Expirată", className: "bg-black/5 text-muted" },
  cancelled: { label: "Anulată", className: "bg-black/5 text-muted" },
};

/** „Visa”, „Mastercard” (serverul trimite marca cu litere mici). */
const brandLabel = (brand: string | null) =>
  brand === "visa" ? "Visa" : brand === "mastercard" ? "Mastercard" : brand ? brand[0].toUpperCase() + brand.slice(1) : "Card";

/** „15 dec. 2026” și „10:52”, pe două rânduri în tabel. */
const shortDate = (iso: string) =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: TIMEZONE, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
const day = (iso: string) =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: TIMEZONE, weekday: "short", day: "numeric", month: "long" }).format(new Date(iso));
const clock = (iso: string) =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export default function MyPaymentsPage() {
  const [filter, setFilter] = useState<PaymentStatus | null>(null);
  const [page, setPage] = useState(1);
  const [load, setLoad] = useState<{
    key: string;
    items: Payment[];
    totalPages: number;
    totalItems: number;
    error: string | null;
  } | null>(null);
  const key = `${filter ?? "all"}:${page}`;

  useEffect(() => {
    const controller = new AbortController();
    getMyPayments(filter, page, controller.signal)
      .then((result) =>
        setLoad({ key, items: result.items, totalPages: result.totalPages, totalItems: result.totalItems, error: null }),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoad({
            key,
            items: [],
            totalPages: 0,
            totalItems: 0,
            error: error instanceof Error ? error.message : "Plățile nu au putut fi încărcate.",
          });
        }
      });
    return () => controller.abort();
  }, [filter, page, key]);

  const current = load?.key === key ? load : null;

  return (
    <>
      <p className="text-[11px] font-bold uppercase tracking-wide text-primary">Istoricul plăților</p>
      <h1 className="mt-2 text-[38px] leading-tight font-normal tracking-tight text-heading">Plățile mele</h1>
      <p className="mt-2 text-[15px] text-muted">
        Toate plățile rezervărilor tale, cu chitanța PDF pentru fiecare plată încasată.
      </p>

      <div role="tablist" className="mt-8 flex gap-8 overflow-x-auto overflow-y-hidden border-b border-black/10">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            type="button"
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => {
              setFilter(f.key);
              setPage(1);
            }}
            className={`-mb-px whitespace-nowrap border-b-2 pb-3 text-[15px] ${
              filter === f.key ? "border-primary text-primary" : "border-transparent text-muted hover:text-heading"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <section className="mt-6 overflow-x-auto rounded-2xl border border-black/10 bg-white">
        {current?.error && (
          <p role="alert" className="px-6 py-5 text-sm text-red-700">
            Plățile nu au putut fi încărcate: {current.error}
          </p>
        )}
        {!current && <p className="px-6 py-5 text-sm text-muted">Se încarcă plățile…</p>}
        {current && !current.error && current.items.length === 0 && (
          <p className="px-6 py-5 text-sm text-muted">
            {filter ? "Nu ai plăți cu această stare." : "Nu ai încă plăți. Rezervările cu preț apar aici după ce le plătești."}
          </p>
        )}
        {current && current.items.length > 0 && (
          <table className="w-full min-w-[820px] text-left text-[13px]">
            <thead className="bg-bg text-[10px] font-semibold uppercase tracking-wide text-muted">
              <tr>
                <th className="px-5 py-3">Data</th>
                <th className="px-5 py-3">Rezervare</th>
                <th className="px-5 py-3">Facilitate și interval</th>
                <th className="px-5 py-3">Sumă</th>
                <th className="px-5 py-3">Card</th>
                <th className="px-5 py-3">Stare</th>
                <th className="px-5 py-3 text-right">Chitanță</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5">
              {current.items.map((p) => {
                const status = STATUS[p.status] ?? STATUS.cancelled;
                const id = String(p.id);
                return (
                  <tr key={id} className="align-top">
                    <td className="whitespace-nowrap px-5 py-4">
                      <span className="block text-heading">{shortDate(p.paidAt ?? p.createdAt ?? "")}</span>
                      <span className="block text-[12px] text-muted">{clock(p.paidAt ?? p.createdAt ?? "")}</span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 font-semibold text-heading">{p.bookingCode}</td>
                    <td className="px-5 py-4">
                      <span className="block text-heading">{p.facility?.name ?? "—"}</span>
                      {p.slot && (
                        <span className="block text-[12px] text-muted">
                          {day(p.slot.startTime)} · {clock(p.slot.startTime)}–{clock(p.slot.endTime)}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <span className="block font-semibold text-heading">{formatLei(p.amount)}</span>
                      <span className="block text-[12px] text-muted">{p.priceTier === "full" ? "preț întreg" : "preț redus"}</span>
                      {p.refundedAmount && p.refundedAmount.amount > 0 && (
                        <span className="block whitespace-nowrap text-[12px] text-red-700">rambursat {formatLei(p.refundedAmount)}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-muted">
                      {p.card?.last4 ? `${brandLabel(p.card.brand)} •••• ${p.card.last4}` : "—"}
                    </td>
                    <td className="px-5 py-4">
                      <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${status.className}`}>
                        {status.label}
                      </span>
                      {p.status === "failed" && p.failureMessage && (
                        <span className="mt-1 block max-w-[180px] text-[11px] text-muted">{p.failureMessage}</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right">
                      {hasReceipt(p) ? (
                        <>
                          <span className="block text-[12px] text-muted">{p.receiptNumber ?? ""}</span>
                          <ReceiptButton paymentId={id} receiptNumber={p.receiptNumber} className="mt-1" />
                        </>
                      ) : p.status === "pending" || p.status === "failed" ? (
                        <Link to="/programari" className="whitespace-nowrap text-[12px] font-semibold text-primary hover:underline">
                          Plătește în „Programările mele”
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {current && current.totalPages > 1 && (
        <div className="mt-5 flex items-center justify-between text-[13px] text-muted">
          <span>
            Pagina {page} din {current.totalPages} · {current.totalItems} plăți
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="h-9 rounded-lg border border-black/10 bg-white px-3 font-semibold text-heading hover:bg-bg disabled:opacity-40"
            >
              ← Înapoi
            </button>
            <button
              type="button"
              disabled={page >= current.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="h-9 rounded-lg border border-black/10 bg-white px-3 font-semibold text-heading hover:bg-bg disabled:opacity-40"
            >
              Înainte →
            </button>
          </div>
        </div>
      )}
    </>
  );
}
