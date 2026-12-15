import { apiDownload, apiRequest, type DownloadedFile } from "./client";

// Plățile, după API-ul din backend: `/bookings/price-quote`, `/payments/{id}/confirm`,
// lista plăților mele (`GET /payments`) și chitanța PDF (`GET /payments/{id}/receipt`).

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
  /** Facilitatea și intervalul rezervării plătite (în lista „Plățile mele”). */
  facility?: { id: number | string; name: string };
  slot?: { startTime: string; endTime: string };
};

export type PaymentsPage = {
  items: Payment[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

/** GET /payments: plățile utilizatorului, cele mai noi primele (opțional după stare). */
export function getMyPayments(status: PaymentStatus | null, page = 1, signal?: AbortSignal): Promise<PaymentsPage> {
  const query = new URLSearchParams({ page: String(page), pageSize: "20" });
  if (status) query.set("status", status);
  return apiRequest<PaymentsPage>(`/payments?${query.toString()}`, "GET", undefined, {}, { signal });
}

/** Are chitanță doar o plată încasată (inclusiv una rambursată ulterior). */
export const hasReceipt = (payment: { status: PaymentStatus }) =>
  payment.status === "succeeded" || payment.status === "refunded";

/**
 * GET /payments/{id}/receipt: chitanța PDF, generată de server la cerere din datele
 * plății. Altfel 409 PAYMENT_NOT_COMPLETED (plata nu e încasată) sau 404 (plata altcuiva).
 */
export function downloadReceipt(paymentId: string | number): Promise<DownloadedFile> {
  return apiDownload(`/payments/${encodeURIComponent(String(paymentId))}/receipt`);
}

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
