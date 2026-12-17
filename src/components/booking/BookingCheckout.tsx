import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import Button from "../common/Button";
import { createBooking, type BookingResponse } from "../../api/bookings";
import { ApiError } from "../../api/client";
import { TEST_CARD_NUMBER, tokenizeCard } from "../../api/cardProcessor";
import { confirmPayment, formatLei, getPriceQuote, type Payment, type PriceQuote } from "../../api/payments";
import { cardBrand, formatCardNumber, formatExpiry, digitsOnly, validateCard, type CardErrors, type CardField, type CardInput } from "../../utils/card";
import { formatDate } from "../../utils/dates";
import { randomId } from "../../utils/randomId";

type Props = {
  facility: { id: string; name: string };
  slot: { date: string; startTime: string; endTime: string };
  timezone: string;
  /** Cât timp plata e în curs, fereastra nu se poate închide. */
  onBusyChange: (busy: boolean) => void;
  /** Rezervarea a fost creată (primește rezervarea): intervalul nu mai e liber în calendar. */
  onBooked: (booking: BookingResponse) => void;
  /** Intervalul a fost luat de altcineva între timp. */
  onSlotUnavailable: () => void;
  onDone: () => void;
  onClose: () => void;
  /**
   * Rezervare deja făcută, dar încă neplătită (din „Programările mele”): fereastra
   * trece direct la plata ei, fără să mai creeze o rezervare.
   */
  existingBooking?: BookingResponse;
  /** Plata a reușit (sau rezervarea nu costă nimic): rezervarea confirmată. */
  onPaid?: (booking: BookingResponse) => void;
};

const fieldOrder: CardField[] = ["number", "expiry", "cvc"];
const inputClass =
  "mt-1 h-11 w-full rounded-lg border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

function timeLabel(value: string, timezone: string) {
  return new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(new Date(value));
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function BookingCheckout({
  facility,
  slot,
  timezone,
  onBusyChange,
  onBooked,
  onSlotUnavailable,
  onDone,
  onClose,
  existingBooking,
  onPaid,
}: Props) {
  const [quoteVersion, setQuoteVersion] = useState(0);
  const [quoteLoad, setQuoteLoad] = useState<{ version: number; quote: PriceQuote | null; error: string | null } | null>(null);
  const [card, setCard] = useState<CardInput>({ number: "", expiry: "", cvc: "" });
  const [fieldErrors, setFieldErrors] = useState<CardErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [booking, setBooking] = useState<BookingResponse | null>(existingBooking ?? null);
  const [expired, setExpired] = useState(false);
  const [result, setResult] = useState<{ booking: BookingResponse; payment: Payment | null } | null>(null);
  const inputs = useRef<Partial<Record<CardField, HTMLInputElement | null>>>({});

  useEffect(() => {
    let active = true;
    getPriceQuote(facility.id, slot.startTime)
      .then((quote) => {
        if (active) setQuoteLoad({ version: quoteVersion, quote, error: null });
      })
      .catch((error: unknown) => {
        if (active) setQuoteLoad({ version: quoteVersion, quote: null, error: errorMessage(error, "Prețul nu a putut fi încărcat.") });
      });
    return () => {
      active = false;
    };
  }, [facility.id, slot.startTime, quoteVersion]);

  const loadingQuote = quoteLoad?.version !== quoteVersion;
  const quote = loadingQuote ? null : quoteLoad?.quote ?? null;
  const quoteError = loadingQuote ? null : quoteLoad?.error ?? null;
  // După ce rezervarea e creată, prețul ei e fixat; nu se mai schimbă.
  const amount = booking?.price ?? quote?.price ?? null;
  const needsPayment = (amount?.amount ?? 0) > 0;
  const brand = cardBrand(card.number);
  const dueAt = booking?.paymentDueAt ?? null;

  const updateCard = (field: CardField, value: string) => {
    const formatted = field === "number" ? formatCardNumber(value) : field === "expiry" ? formatExpiry(value) : digitsOnly(value).slice(0, 4);
    setCard((current) => ({ ...current, [field]: formatted }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const finish = (paidBooking: BookingResponse, payment: Payment | null) => {
    setResult({ booking: paidBooking, payment });
    // Lista din „Programările mele” trece rezervarea din „Așteaptă plata” în „Confirmată”.
    onPaid?.(paidBooking);
    onDone();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!amount || submitting || expired) return;

    if (needsPayment) {
      const errors = validateCard(card, new Date());
      const firstInvalid = fieldOrder.find((field) => errors[field]);
      setFieldErrors(errors);
      if (firstInvalid) {
        inputs.current[firstInvalid]?.focus();
        return;
      }
    }

    setSubmitting(true);
    onBusyChange(true);
    setFormError(null);
    try {
      let current = booking;
      if (!current) {
        current = await createBooking({
          facilityId: facility.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          expectedPrice: amount.amount,
        });
        setBooking(current);
        onBooked(current);
      }
      if (!current.payment) {
        finish(current, null);
        return;
      }
      // Cu un procesator real, aici SDK-ul lui ar crea tokenul; serverul primește doar tokenul.
      const payment = await confirmPayment(current.payment.id, tokenizeCard(card.number), randomId());
      finish({ ...current, status: "confirmed", payment: { ...current.payment, status: payment.status, paidAt: payment.paidAt } }, payment);
    } catch (error: unknown) {
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === "PRICE_CHANGED") {
        setQuoteVersion((version) => version + 1);
        setFormError("Prețul s-a schimbat între timp. Verifică noul preț și apasă din nou pe Plătește.");
      } else if (code === "PAYMENT_DECLINED") {
        setCard((current) => ({ ...current, cvc: "" }));
        setFormError(`${errorMessage(error, "Plata a fost refuzată.")} Poți încerca din nou sau cu alt card.`);
      } else if (code === "PAYMENT_EXPIRED") {
        setExpired(true);
        onSlotUnavailable();
        setFormError(errorMessage(error, "Timpul pentru plată a expirat."));
      } else if (error instanceof ApiError && error.status === 409 && !booking) {
        onSlotUnavailable();
        setFormError(errorMessage(error, "Intervalul nu mai este disponibil. Alege altă oră."));
      } else {
        setFormError(errorMessage(error, "Plata nu a putut fi procesată. Încearcă din nou."));
      }
    } finally {
      setSubmitting(false);
      onBusyChange(false);
    }
  };

  if (result) {
    const { booking: paid, payment } = result;
    return (
      <div>
        <p className="text-sm text-muted">
          Rezervarea la {facility.name} pentru {formatDate(slot.date)}, {timeLabel(slot.startTime, timezone)}–
          {timeLabel(slot.endTime, timezone)} este confirmată{payment ? " și plătită" : ""}.
        </p>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg bg-bg p-4 text-sm">
          <dt className="text-muted">Cod rezervare</dt>
          <dd className="font-semibold">{paid.code}</dd>
          <dt className="text-muted">Sumă plătită</dt>
          <dd className="font-semibold">{payment ? formatLei(payment.amount) : "Gratuit"}</dd>
          {payment?.card?.last4 && (
            <>
              <dt className="text-muted">Card</dt>
              <dd className="capitalize">{payment.card.brand} •••• {payment.card.last4}</dd>
            </>
          )}
          {payment?.receiptNumber && (
            <>
              <dt className="text-muted">Chitanță</dt>
              <dd>{payment.receiptNumber}</dd>
            </>
          )}
        </dl>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Link
            to="/programari"
            className="flex h-11 items-center justify-center rounded-lg border border-primary px-4 text-sm font-medium text-primary hover:bg-bg md:h-10"
          >
            Programările mele
          </Link>
          <Button onClick={onClose}>Închide</Button>
        </div>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={submit}>
      <div className="rounded-lg bg-bg p-4 text-sm">
        <p className="font-semibold">{facility.name}</p>
        <p className="mt-1 text-muted">
          {formatDate(slot.date)}, {timeLabel(slot.startTime, timezone)}–{timeLabel(slot.endTime, timezone)}
        </p>
      </div>

      <div className="mt-4 flex items-start justify-between gap-4 border-b border-gray-100 pb-4">
        <div>
          <p className="text-sm text-muted">De plată</p>
          {loadingQuote && !booking ? (
            <p className="mt-1 text-sm text-muted">Se calculează prețul…</p>
          ) : amount ? (
            <p className="mt-1 text-2xl font-bold">
              {formatLei(amount)}
              {(booking?.priceTier ?? quote?.priceTier) === "reduced" && quote && (
                <span className="ml-2 text-sm font-normal text-muted line-through">{formatLei(quote.fullPrice)}</span>
              )}
            </p>
          ) : null}
          {quote && !booking && <p className="mt-1 text-xs text-muted">{quote.note}</p>}
        </div>
        {amount && (
          <span
            className={`mt-1 shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
              (booking?.priceTier ?? quote?.priceTier) === "reduced" ? "bg-lime text-sidebar" : "bg-gray-100 text-heading"
            }`}
          >
            {(booking?.priceTier ?? quote?.priceTier) === "reduced" ? "Preț redus" : "Preț întreg"}
          </span>
        )}
      </div>

      {quoteError && !booking && (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {quoteError}
        </p>
      )}

      {amount && needsPayment && (
        <>
          <fieldset className="mt-4">
            <legend className="text-sm font-semibold">Metoda de plată</legend>
            <label className="mt-2 flex items-center gap-3 rounded-lg border border-primary bg-primary/5 p-3 text-sm">
              <input type="radio" name="method" checked readOnly className="accent-primary" />
              <span className="flex-1 font-medium">Card bancar</span>
              <span className="text-xs text-muted">Visa · Mastercard</span>
            </label>
          </fieldset>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <label className="col-span-2 text-sm font-medium">
              Numărul cardului
              <span className="relative block">
                <input
                  ref={(element) => {
                    inputs.current.number = element;
                  }}
                  className={`${inputClass} pr-24 ${fieldErrors.number ? "border-red-500" : "border-gray-300"}`}
                  inputMode="numeric"
                  autoComplete="cc-number"
                  placeholder="1234 5678 9012 3456"
                  value={card.number}
                  onChange={(event) => updateCard("number", event.target.value)}
                  aria-invalid={Boolean(fieldErrors.number)}
                  aria-describedby={fieldErrors.number ? "card-number-error" : undefined}
                  disabled={submitting || expired}
                />
                {brand && <span className="absolute right-3 top-1/2 mt-0.5 -translate-y-1/2 text-xs font-semibold text-primary">{brand}</span>}
              </span>
              {fieldErrors.number && <span id="card-number-error" className="mt-1 block text-xs font-normal text-red-700">{fieldErrors.number}</span>}
            </label>
            <label className="text-sm font-medium">
              Data expirării
              <input
                ref={(element) => {
                  inputs.current.expiry = element;
                }}
                className={`${inputClass} ${fieldErrors.expiry ? "border-red-500" : "border-gray-300"}`}
                inputMode="numeric"
                autoComplete="cc-exp"
                placeholder="LL/AA"
                value={card.expiry}
                onChange={(event) => updateCard("expiry", event.target.value)}
                aria-invalid={Boolean(fieldErrors.expiry)}
                aria-describedby={fieldErrors.expiry ? "card-expiry-error" : undefined}
                disabled={submitting || expired}
              />
              {fieldErrors.expiry && <span id="card-expiry-error" className="mt-1 block text-xs font-normal text-red-700">{fieldErrors.expiry}</span>}
            </label>
            <label className="text-sm font-medium">
              CVC
              <input
                ref={(element) => {
                  inputs.current.cvc = element;
                }}
                className={`${inputClass} ${fieldErrors.cvc ? "border-red-500" : "border-gray-300"}`}
                inputMode="numeric"
                autoComplete="cc-csc"
                placeholder="123"
                value={card.cvc}
                onChange={(event) => updateCard("cvc", event.target.value)}
                aria-invalid={Boolean(fieldErrors.cvc)}
                aria-describedby={fieldErrors.cvc ? "card-cvc-error" : undefined}
                disabled={submitting || expired}
              />
              {fieldErrors.cvc && <span id="card-cvc-error" className="mt-1 block text-xs font-normal text-red-700">{fieldErrors.cvc}</span>}
            </label>
          </div>

          <p className="mt-3 text-xs text-muted">
            Datele cardului merg direct la procesatorul de plăți; aplicația nu le primește și nu le salvează.
          </p>
          {import.meta.env.DEV && (
            <p className="mt-1 text-xs text-muted">Mediu de test: folosește cardul {TEST_CARD_NUMBER}, orice dată viitoare și orice CVC.</p>
          )}
        </>
      )}

      {dueAt && !expired && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Intervalul este păstrat pentru tine până la {timeLabel(dueAt, timezone)}. Dacă nu plătești până atunci, se eliberează.
        </p>
      )}
      {formError && (
        <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {formError}
        </p>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={submitting}>
          {expired ? "Închide" : "Renunță"}
        </Button>
        {!expired && (
          <Button type="submit" disabled={submitting || !amount}>
            {submitting
              ? needsPayment ? "Se procesează plata…" : "Se rezervă…"
              : needsPayment && amount ? `Plătește ${formatLei(amount)}` : "Confirmă rezervarea"}
          </Button>
        )}
      </div>
    </form>
  );
}
