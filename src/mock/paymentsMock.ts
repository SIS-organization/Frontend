import { ApiError, getAuthToken } from "../api/client";
import type { BookingResponse } from "../api/bookings";
import type { Money, Payment, PriceQuote } from "../api/payments";
import { mockRoleForToken } from "./authMock";
import { storedFacility } from "./facilityStore";
import { randomId } from "../utils/randomId";

// Plățile în modul mock, după regulile din backend (branch-ul lui Iustin):
//  - prețurile (lei / interval de 60 de minute) sunt ale fiecărei facilități din facilityStore.ts;
//  - studenții și cadrele didactice au primele 4 rezervări din lună la preț redus;
//  - rezervarea nouă așteaptă plata 15 minute, apoi se anulează și intervalul se eliberează;
//  - tokenurile de test sunt aceleași ca în `payment_processor.py`.

/** Prețurile folosite dacă facilitatea nu mai există în mock (nu ar trebui să se întâmple). */
const FALLBACK_PRICES = { full: 35, reduced: 15 };

/**
 * Prețurile unui interval de 60 de minute la facilitate (lei). Vin din facilityStore.ts,
 * deci o modificare făcută din „Administrare · Facilități” se vede imediat la rezervare.
 */
function pricesOf(facilityId: string) {
  const facility = storedFacility(facilityId);
  return facility ? { full: facility.fullPrice, reduced: facility.reducedPrice } : FALLBACK_PRICES;
}

const MONTHLY_REDUCED = 4;
const PAYMENT_TIMEOUT_MINUTES = 15;

const SUCCESS: Record<string, { brand: string; last4: string }> = {
  tok_visa: { brand: "visa", last4: "4242" },
  tok_mastercard: { brand: "mastercard", last4: "4444" },
};
const DECLINED: Record<string, [string, string]> = {
  tok_declined: ["card_declined", "Cardul a fost refuzat de bancă."],
  tok_insufficient_funds: ["insufficient_funds", "Fonduri insuficiente pe card."],
  tok_expired_card: ["expired_card", "Cardul a expirat."],
};

const payments = new Map<string, Payment>();
let receiptCounter = 120;

const lei = (amount: number): Money => ({ amount, currency: "RON" });
const monthOf = (iso: string) => iso.slice(0, 7);

function hasReducedPrice() {
  const role = mockRoleForToken(getAuthToken());
  return role === "student" || role === "professor";
}

export function priceQuote(
  facilityId: string,
  startTime: string,
  bookings: BookingResponse[],
): PriceQuote {
  const prices = pricesOf(facilityId);
  const reduced = hasReducedPrice();
  const used = bookings.filter(
    (booking) =>
      booking.priceTier === "reduced" &&
      booking.status !== "cancelled" &&
      monthOf(booking.startTime) === monthOf(startTime),
  ).length;
  const remaining = reduced ? Math.max(0, MONTHLY_REDUCED - used) : null;
  const tier = remaining ? "reduced" : "full";
  const note =
    remaining === null
      ? "Preț întreg (fără rezervări la preț redus)."
      : tier === "full"
        ? "Ai folosit cele 4 rezervări ale lunii la preț redus: preț întreg."
        : remaining === 1
          ? "Ultima rezervare din lună la preț redus."
          : `Preț redus · după aceasta mai ai ${remaining - 1} la preț redus în lună.`;

  return {
    facilityId,
    startTime,
    priceTier: tier,
    price: lei(tier === "reduced" ? prices.reduced : prices.full),
    fullPrice: lei(prices.full),
    reducedPrice: reduced ? lei(prices.reduced) : null,
    reducedRemaining: remaining,
    paymentTimeoutMinutes: PAYMENT_TIMEOUT_MINUTES,
    note,
  };
}

/** Fixează prețul unei rezervări noi și, dacă nu e gratuită, îi creează plata `pending`. */
export function priceNewBooking(booking: BookingResponse, quote: PriceQuote, expectedPrice?: number) {
  if (expectedPrice !== undefined && expectedPrice !== quote.price.amount) {
    throw new ApiError(
      "Prețul s-a schimbat de la afișare. Verifică noul preț și confirmă din nou.",
      409,
      "PRICE_CHANGED",
    );
  }
  booking.priceTier = quote.priceTier;
  booking.price = quote.price;
  if (quote.price.amount <= 0) {
    booking.payment = null;
    return;
  }

  const id = randomId();
  const expiresAt = new Date(Date.now() + PAYMENT_TIMEOUT_MINUTES * 60_000).toISOString();
  payments.set(id, {
    id,
    bookingId: booking.id,
    bookingCode: booking.code,
    priceTier: quote.priceTier,
    amount: quote.price,
    status: "pending",
    method: "card",
    card: null,
    expiresAt,
    refunds: [],
    createdAt: new Date().toISOString(),
  });
  booking.status = "pending_payment";
  booking.paymentDueAt = expiresAt;
  booking.payment = { id, status: "pending", amount: quote.price, paidAt: null };
}

/** POST /payments/{id}/confirm */
export function confirmPayment(paymentId: string, token: string, bookings: BookingResponse[]): Payment {
  const payment = payments.get(paymentId);
  if (!payment) throw new ApiError(`Plata ${paymentId} nu există.`, 404, "NOT_FOUND");
  const booking = bookings.find((item) => item.id === payment.bookingId);

  if (payment.status === "succeeded") {
    throw new ApiError("Rezervarea este deja plătită.", 409, "PAYMENT_ALREADY_COMPLETED");
  }
  const open = payment.status === "pending" || payment.status === "failed";
  if (open && payment.expiresAt && new Date(payment.expiresAt) <= new Date()) {
    payment.status = "expired";
    if (booking) Object.assign(booking, { status: "cancelled", canCancel: false });
  }
  if (payment.status !== "pending" && payment.status !== "failed") {
    throw new ApiError(
      "Timpul pentru plată a expirat sau rezervarea a fost anulată; intervalul a fost eliberat.",
      409,
      "PAYMENT_EXPIRED",
    );
  }

  const charge = SUCCESS[token];
  if (!charge) {
    const [code, message] = DECLINED[token] ?? ["invalid_payment_method", "Metoda de plată nu este validă."];
    Object.assign(payment, { status: "failed", failureCode: code, failureMessage: message });
    if (booking?.payment) booking.payment.status = "failed";
    throw new ApiError(message, 402, "PAYMENT_DECLINED");
  }

  receiptCounter += 1;
  const paidAt = new Date().toISOString();
  Object.assign(payment, {
    status: "succeeded",
    card: charge,
    failureCode: null,
    failureMessage: null,
    paidAt,
    receiptNumber: `CH-${paidAt.slice(0, 4)}-${String(receiptCounter).padStart(6, "0")}`,
  });
  if (booking) {
    booking.status = "confirmed";
    booking.paymentDueAt = null;
    booking.payment = { id: payment.id, status: "succeeded", amount: payment.amount, paidAt };
  }
  return { ...payment };
}

/** Toate plățile din mock (pentru GET /payments), cele mai noi primele. */
export function listPayments(): Payment[] {
  return [...payments.values()]
    .map((payment) => ({ ...payment, refunds: [...(payment.refunds ?? [])] }))
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

/** GET /payments/{id} */
export function getPayment(paymentId: string): Payment {
  const payment = payments.get(paymentId);
  if (!payment) throw new ApiError(`Plata ${paymentId} nu există.`, 404, "NOT_FOUND");
  return { ...payment, refunds: [...(payment.refunds ?? [])] };
}

/** Rezervările demo din „Programările mele” sunt deja plătite. */
export function seedPaidBooking(booking: BookingResponse, token: keyof typeof SUCCESS) {
  const prices = pricesOf(booking.facility.id);
  const amount = lei(booking.priceTier === "full" ? prices.full : prices.reduced);
  const paidAt = booking.createdAt ?? new Date().toISOString();
  receiptCounter += 1;
  const id = `pay-${booking.id}`;
  payments.set(id, {
    id,
    bookingId: booking.id,
    bookingCode: booking.code,
    priceTier: booking.priceTier ?? "reduced",
    amount,
    status: "succeeded",
    method: "card",
    card: SUCCESS[token],
    paidAt,
    receiptNumber: `CH-${paidAt.slice(0, 4)}-${String(receiptCounter).padStart(6, "0")}`,
    refunds: [],
    createdAt: paidAt,
  });
  booking.price = amount;
  booking.payment = { id, status: "succeeded", amount, paidAt };
}

/** La anulare, plata încasată se rambursează integral (ca `refund_for_cancellation` din backend). */
export function refundForCancellation(booking: BookingResponse) {
  const payment = booking.payment ? payments.get(String(booking.payment.id)) : undefined;
  if (!payment) return;
  if (payment.status === "pending" || payment.status === "failed") {
    payment.status = "cancelled";
  } else if (payment.status === "succeeded") {
    const now = new Date().toISOString();
    payment.status = "refunded";
    payment.refundedAmount = payment.amount;
    payment.refunds = [
      ...(payment.refunds ?? []),
      { id: randomId(), amount: payment.amount, initiatedBy: "user", reason: null, status: "succeeded", createdAt: now, completedAt: now },
    ];
  }
  booking.payment = {
    id: payment.id,
    status: payment.status,
    amount: payment.amount,
    paidAt: payment.paidAt ?? null,
    refundedAmount: payment.refundedAmount ?? null,
  };
}
