import { apiRequest } from "./client";
import type { CancellationSource, Money, PaymentSummary, PriceTier } from "./payments";
import { randomId } from "../utils/randomId";

export type UserQuota = {
  month: string;
  included: number | null;
  used: number;
  remaining: number | null;
  resetsOn?: string;
  priority: boolean;
  limitReached: boolean;
  appliesTo?: "student" | "professor_unlimited" | "external_none";
};

export type BookingInput = {
  facilityId: string;
  startTime: string;
  endTime: string;
  notes?: string;
  /** Prețul arătat utilizatorului; dacă între timp s-a schimbat, backend-ul răspunde 409 PRICE_CHANGED. */
  expectedPrice?: number;
};

export type BookingResponse = {
  id: string;
  code: string;
  facility: {
    id: string;
    name: string;
    campus?: string;
  };
  startTime: string;
  endTime: string;
  durationMinutes?: number;
  status:
    | "in_verification"
    | "confirmed"
    | "rejected"
    | "cancelled"
    | "awaiting_transfer"
    | "pending_payment"
    | "completed";
  usesIncludedQuota?: boolean;
  priceTier?: PriceTier | null;
  price?: Money | null;
  /** Plata rezervării (null dacă rezervarea nu costă nimic). */
  payment?: PaymentSummary | null;
  /** Până când trebuie plătită; după aceea intervalul se eliberează. */
  paymentDueAt?: string | null;
  cancelledAt?: string | null;
  cancelledBy?: CancellationSource | null;
  cancelReason?: string | null;
  cancellableUntil?: string | null;
  canCancel?: boolean;
  canReleaseEarly?: boolean;
  quotaRefunded?: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type BookingListResponse = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  items: BookingResponse[];
};

export type BookingScope = "upcoming" | "history" | "all";

export type BookingFilters = {
  scope?: BookingScope;
  status?: BookingResponse["status"];
  facilityId?: string;
  page?: number;
  pageSize?: number;
};

export type CancelBookingResult = {
  booking: BookingResponse;
  quotaRestored: boolean;
  waitlistNotified: number;
  /** Rambursarea integrală, dacă rezervarea fusese plătită. */
  refund?: { amount: Money } | null;
};

/** Motivul pentru care rezervarea din linkul rapid nu se mai poate anula. */
export type QuickCancelBlock = "CANCELLATION_WINDOW_EXPIRED" | "BOOKING_NOT_CANCELLABLE_IN_STATE";

/** GET /bookings/quick-cancel/{token}: rezervarea și dacă se mai poate anula. */
export type QuickCancelInfo = {
  booking: BookingResponse;
  canCancel: boolean;
  reasonIfNot: QuickCancelBlock | string | null;
};

export async function getUserQuota(month?: string): Promise<UserQuota> {
  const query = month ? `?month=${encodeURIComponent(month)}` : "";
  return apiRequest<UserQuota>(`/users/me/quota${query}`);
}

export async function createBooking(payload: BookingInput): Promise<BookingResponse> {
  return apiRequest<BookingResponse>("/bookings", "POST", payload, {
    "Idempotency-Key": randomId(),
  });
}

export async function getBookingDetails(id: string): Promise<BookingResponse> {
  return apiRequest<BookingResponse>(`/bookings/${encodeURIComponent(id)}`);
}

export async function getMyBookings(filters: BookingFilters = {}): Promise<BookingListResponse> {
  const query = new URLSearchParams();
  if (filters.scope) query.set("scope", filters.scope);
  if (filters.status) query.set("status", filters.status);
  if (filters.facilityId) query.set("facilityId", filters.facilityId);
  query.set("page", String(filters.page ?? 1));
  query.set("pageSize", String(filters.pageSize ?? 20));
  return apiRequest<BookingListResponse>(`/bookings?${query.toString()}`);
}

export async function cancelBooking(id: string, reason?: string): Promise<CancelBookingResult> {
  const body = reason?.trim() ? { reason: reason.trim() } : undefined;
  return apiRequest<CancelBookingResult>(
    `/bookings/${encodeURIComponent(id)}/cancel`,
    "POST",
    body,
  );
}

export async function releaseEarly(id: string, releaseFrom = new Date().toISOString()): Promise<BookingResponse> {
  return apiRequest<BookingResponse>(
    `/bookings/${encodeURIComponent(id)}/release-early`,
    "POST",
    { releaseFrom },
  );
}

/**
 * Linkul rapid de anulare din reminder („Nu mai poți ajunge? Eliberează locul”).
 * Tokenul este legat de cont și expiră la începutul rezervării: 410 LINK_EXPIRED;
 * un token alterat sau al altui cont primește 404.
 */
export async function getQuickCancel(token: string): Promise<QuickCancelInfo> {
  return apiRequest<QuickCancelInfo>(`/bookings/quick-cancel/${encodeURIComponent(token)}`);
}

/** Confirmă anularea prin linkul rapid (aceleași reguli ca anularea obișnuită). */
export async function confirmQuickCancel(token: string): Promise<CancelBookingResult> {
  return apiRequest<CancelBookingResult>(`/bookings/quick-cancel/${encodeURIComponent(token)}`, "POST");
}

/**
 * Mută rezervarea în alt interval al aceleiași facilități (PATCH /bookings/{id}).
 * Rezervarea își păstrează codul, prețul, plata și cota; ora veche se eliberează
 * (o primește lista de așteptare). Erori: 422 MODIFICATION_WINDOW_EXPIRED (sub 2 ore),
 * 409 pentru un interval ocupat / blocat, 409 INVALID_BOOKING_STATE (rezervare inactivă).
 */
export async function rescheduleBooking(id: string, slot: { startTime: string; endTime: string }): Promise<BookingResponse> {
  return apiRequest<BookingResponse>(`/bookings/${encodeURIComponent(id)}`, "PATCH", slot);
}
