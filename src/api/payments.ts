import { apiRequest } from "./client";

// Plățile, după API-ul din backend (`/bookings/price-quote`, `/payments/{id}/confirm`).

export type Money = { amount: number; currency: "RON" };
export type PriceTier = "reduced" | "full";
export type CancellationSource = "user" | "administrator" | "maintenance" | "university_activity" | "system";
export type PaymentStatus = "pending" | "succeeded" | "failed" | "expired" | "cancelled" | "refunded";

export type PriceQuote = {
  facilityId: string | number;
  startTime: string;
  priceTier: PriceTier;
  price: Money;
  fullPrice: Money;
  reducedPrice: Money | null;
  reducedRemaining: number | null;
  paymentTimeoutMinutes: number;
  note: string;
};

export type PaymentSummary = {
  id: number | string;
  status: PaymentStatus;
  amount: Money;
  paidAt?: string | null;
  refundedAmount?: Money | null;
};

export type Refund = {
  id: number | string;
  amount: Money;
  initiatedBy: CancellationSource;
  reason?: string | null;
  status: "pending" | "succeeded" | "failed";
  createdAt: string;
  completedAt?: string | null;
};

export type Payment = PaymentSummary & {
  bookingId: number | string;
  bookingCode: string;
  priceTier: PriceTier;
  method: "card";
  card: { brand: string | null; last4: string | null } | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  expiresAt?: string | null;
  receiptNumber?: string | null;
  refunds?: Refund[];
  createdAt?: string;
};

export function getPriceQuote(facilityId: string, startTime: string): Promise<PriceQuote> {
  const query = new URLSearchParams({ facilityId, startTime });
  return apiRequest<PriceQuote>(`/bookings/price-quote?${query.toString()}`);
}

export function getPayment(paymentId: string | number): Promise<Payment> {
  return apiRequest<Payment>(`/payments/${encodeURIComponent(String(paymentId))}`);
}

export function confirmPayment(paymentId: string | number, paymentMethodToken: string, idempotencyKey: string) {
  return apiRequest<Payment>(
    `/payments/${encodeURIComponent(String(paymentId))}/confirm`,
    "POST",
    { paymentMethodToken },
    { "Idempotency-Key": idempotencyKey },
  );
}

export const formatLei = (money: Money) =>
  `${new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(money.amount)} lei`;
