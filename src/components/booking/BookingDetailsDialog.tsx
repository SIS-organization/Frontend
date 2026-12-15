import { useEffect, useState, type ReactNode } from "react";
import Modal from "../common/Modal";
import Button from "../common/Button";
import { getBookingDetails, type BookingResponse } from "../../api/bookings";
import ReceiptButton from "./ReceiptButton";
import { formatLei, getPayment, hasReceipt, type CancellationSource, type Payment, type PaymentStatus } from "../../api/payments";

// Fereastra „Detalii” din Programările mele: rezervarea (GET /bookings/{id}) și plata ei
// (GET /payments/{id}) – cardul, suma, tariful, chitanța și eventualele rambursări.

type Props = {
  bookingId: string | null;
  onClose: () => void;
  /** Arată butonul „Anulează rezervarea” (doar pentru rezervările care urmează). */
  onCancel?: () => void;
};

const TIMEZONE = "Europe/Bucharest";

const bookingStatus: Record<string, { label: string; className: string }> = {
  confirmed: { label: "Confirmată", className: "bg-[#e3f0ee] text-primary" },
  pending_payment: { label: "Așteaptă plata", className: "bg-amber-50 text-amber-900" },
  cancelled: { label: "Anulată", className: "bg-red-50 text-red-700" },
  completed: { label: "Finalizată", className: "bg-black/5 text-muted" },
};

const paymentStatus: Record<PaymentStatus, { label: string; className: string }> = {
  succeeded: { label: "Plătită", className: "bg-[#e3f0ee] text-primary" },
  pending: { label: "Așteaptă plata", className: "bg-amber-50 text-amber-900" },
  failed: { label: "Plată refuzată", className: "bg-red-50 text-red-700" },
  expired: { label: "Expirată", className: "bg-black/5 text-muted" },
  cancelled: { label: "Anulată", className: "bg-black/5 text-muted" },
  refunded: { label: "Rambursată", className: "bg-blue-50 text-blue-800" },
};

const cancelledByLabel: Record<CancellationSource, string> = {
  user: "de tine",
  administrator: "de administrator",
  maintenance: "pentru mentenanță",
  university_activity: "pentru o activitate USV",
  system: "automat",
};

const brandLabel = (brand: string | null) =>
  brand === "visa" ? "Visa" : brand === "mastercard" ? "Mastercard" : brand ? brand[0].toUpperCase() + brand.slice(1) : "Card";

function dateTime(value: string) {
  return new Intl.DateTimeFormat("ro-RO", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TIMEZONE,
  }).format(new Date(value));
}

function slotLabel(booking: BookingResponse) {
  const day = new Intl.DateTimeFormat("ro-RO", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TIMEZONE }).format(
    new Date(booking.startTime),
  );
  const time = (value: string) =>
    new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TIMEZONE }).format(new Date(value));
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${time(booking.startTime)}–${time(booking.endTime)}`;
}

function Pill({ label, className }: { label: string; className: string }) {
  return <span className={`rounded-md px-2 py-1 text-[11px] font-semibold ${className}`}>{label}</span>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium text-heading">{children}</dd>
    </>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-4 rounded-xl border border-black/10 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-primary">{title}</h3>
        {aside}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">{children}</dl>
    </section>
  );
}

type Load = { id: string; booking: BookingResponse | null; payment: Payment | null; error: string | null };

export default function BookingDetailsDialog({ bookingId, onClose, onCancel }: Props) {
  const [load, setLoad] = useState<Load | null>(null);

  useEffect(() => {
    if (!bookingId) return;
    let active = true;
    (async () => {
      try {
        const booking = await getBookingDetails(bookingId);
        // Fără plată (rezervare gratuită sau de dinainte de plăți) nu avem ce încărca în plus.
        const payment = booking.payment ? await getPayment(booking.payment.id).catch(() => null) : null;
        if (active) setLoad({ id: bookingId, booking, payment, error: null });
      } catch (error: unknown) {
        if (active) {
          setLoad({
            id: bookingId,
            booking: null,
            payment: null,
            error: error instanceof Error ? error.message : "Detaliile nu au putut fi încărcate.",
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [bookingId]);

  const current = load?.id === bookingId ? load : null;
  const booking = current?.booking ?? null;
  const payment = current?.payment ?? null;
  const summary = booking?.payment ?? null;
  const status = booking ? bookingStatus[booking.status] ?? { label: booking.status, className: "bg-black/5 text-muted" } : null;
  const tier = payment?.priceTier ?? booking?.priceTier ?? null;
  const amount = payment?.amount ?? summary?.amount ?? booking?.price ?? null;
  const shownPaymentStatus = payment?.status ?? summary?.status ?? null;
  const refunds = payment?.refunds ?? [];
  const refunded = payment?.refundedAmount ?? summary?.refundedAmount ?? null;

  return (
    <Modal open={bookingId !== null} onClose={onClose} title="Detaliile rezervării">
      {!current ? (
        <p className="py-6 text-center text-sm text-muted">Se încarcă detaliile…</p>
      ) : current.error || !booking ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {current.error ?? "Rezervarea nu a fost găsită."}
        </p>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-black/10">
            <div className="flex items-center justify-between bg-sidebar px-4 py-3 text-[11px]">
              <span className="font-semibold text-lime">{booking.code}</span>
              {status && <Pill {...status} />}
            </div>
            <div className="px-4 py-4">
              <p className="text-[17px] font-semibold text-heading">{booking.facility.name}</p>
              <p className="mt-1 text-[13px] text-muted">{slotLabel(booking)}</p>
              <p className="mt-1 text-[12px] text-muted">
                {booking.durationMinutes ?? 60} minute · {booking.facility.campus ?? "Campus USV"}
              </p>
            </div>
          </div>

          <Section title="Plata" aside={shownPaymentStatus && <Pill {...paymentStatus[shownPaymentStatus]} />}>
            {amount ? (
              <>
                <Row label="Sumă">{amount.amount > 0 ? formatLei(amount) : "Gratuit"}</Row>
                {tier && <Row label="Tarif">{tier === "reduced" ? "Preț redus (din cele 4 ale lunii)" : "Preț întreg"}</Row>}
                {payment && <Row label="Metodă">Card bancar</Row>}
                {payment?.card?.last4 && (
                  <Row label="Card">
                    {brandLabel(payment.card.brand)} •••• {payment.card.last4}
                  </Row>
                )}
                {(payment?.paidAt ?? summary?.paidAt) && <Row label="Plătită pe">{dateTime((payment?.paidAt ?? summary?.paidAt) as string)}</Row>}
                {payment?.receiptNumber && <Row label="Nr. chitanță">{payment.receiptNumber}</Row>}
                {payment && hasReceipt(payment) && (
                  <Row label="Chitanță">
                    <ReceiptButton paymentId={payment.id} receiptNumber={payment.receiptNumber} />
                  </Row>
                )}
                {shownPaymentStatus === "pending" && (payment?.expiresAt ?? booking.paymentDueAt) && (
                  <Row label="Plătește până la">{dateTime((payment?.expiresAt ?? booking.paymentDueAt) as string)}</Row>
                )}
                {shownPaymentStatus === "failed" && payment?.failureMessage && <Row label="Motiv">{payment.failureMessage}</Row>}
              </>
            ) : (
              <p className="col-span-2 text-muted">Rezervarea nu are o plată asociată.</p>
            )}
          </Section>

          {(refunded || refunds.length > 0) && (
            <Section title="Rambursare">
              {refunds.length > 0
                ? refunds.map((refund) => (
                    <Row key={refund.id} label={dateTime(refund.completedAt ?? refund.createdAt)}>
                      {formatLei(refund.amount)} înapoi pe card
                      {refund.status === "pending" ? " (în curs)" : ""}
                    </Row>
                  ))
                : refunded && <Row label="Sumă rambursată">{formatLei(refunded)}</Row>}
            </Section>
          )}

          <Section title="Istoric">
            {booking.createdAt && <Row label="Rezervată pe">{dateTime(booking.createdAt)}</Row>}
            {booking.status === "cancelled" && booking.cancelledAt && (
              <Row label="Anulată pe">
                {dateTime(booking.cancelledAt)}
                {booking.cancelledBy ? `, ${cancelledByLabel[booking.cancelledBy]}` : ""}
              </Row>
            )}
            {booking.cancelReason && <Row label="Motiv anulare">{booking.cancelReason}</Row>}
            {booking.status !== "cancelled" && booking.cancellableUntil && (
              <Row label="Poți anula până la">{dateTime(booking.cancellableUntil)}</Row>
            )}
            {booking.status !== "cancelled" && amount && amount.amount > 0 && (
              <p className="col-span-2 mt-1 text-[12px] text-muted">
                Dacă anulezi rezervarea, primești înapoi pe card toată suma plătită.
              </p>
            )}
          </Section>
        </>
      )}

      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel && booking && (booking.status === "confirmed" || booking.status === "pending_payment") && (
          <Button variant="danger" onClick={onCancel}>
            Anulează rezervarea
          </Button>
        )}
        <Button onClick={onClose}>Închide</Button>
      </div>
    </Modal>
  );
}
