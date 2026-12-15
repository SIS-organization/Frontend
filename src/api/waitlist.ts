import type { BookingResponse } from "./bookings";
import { apiRequest } from "./client";

// Lista de așteptare (Epic 7), după contractul backend-ului:
//   GET /waitlist, POST /waitlist, DELETE /waitlist/{id},
//   POST /waitlist/{id}/accept (acceptă oferta), POST /waitlist/{id}/decline (o refuză).

export type WaitlistStatus = "active" | "offered" | "fulfilled" | "declined" | "expired" | "cancelled";

export type WaitlistEntry = {
  id: string;
  facility: { id: string; name: string };
  user?: { id: string; name: string };
  startTime: string;
  endTime: string;
  position: number | null;
  status: WaitlistStatus;
  replaceBookingId: string | null;
  offerExpiresAt: string | null;
  createdAt: string;
};

/** Corpul POST /waitlist. `replaceBookingId` = la eliberare, rezervarea indicată se mută aici. */
export type JoinWaitlistInput = {
  facilityId: string;
  startTime: string;
  endTime: string;
  replaceBookingId?: string | null;
};

/** Doar intrările încă deschise (pe listă sau cu ofertă) contează în interfață. */
export function isOpenEntry(entry: WaitlistEntry): boolean {
  return entry.status === "active" || entry.status === "offered";
}

export async function getMyWaitlist(): Promise<WaitlistEntry[]> {
  return apiRequest<WaitlistEntry[]>("/waitlist");
}

/**
 * Înscrierea pe un interval ocupat. Backend-ul refuză (409) un interval liber
 * (SLOT_IS_FREE_BOOK_DIRECTLY), unul blocat, unul rezervat deja de tine sau o a
 * doua înscriere pe același interval (ALREADY_ON_WAITLIST).
 */
export async function joinWaitlist(input: JoinWaitlistInput): Promise<WaitlistEntry> {
  // Id-urile circulă ca text (ca la POST /bookings); backend-ul le citește ca numere.
  const body: JoinWaitlistInput = { facilityId: input.facilityId, startTime: input.startTime, endTime: input.endTime };
  if (input.replaceBookingId) body.replaceBookingId = input.replaceBookingId;
  return apiRequest<WaitlistEntry>("/waitlist", "POST", body);
}

export async function leaveWaitlist(id: string): Promise<void> {
  await apiRequest<void>(`/waitlist/${encodeURIComponent(id)}`, "DELETE");
}

/**
 * Acceptă oferta: întoarce rezervarea nouă. Dacă intrarea avea `replaceBookingId`,
 * rezervarea veche este anulată de server (mutare, cota rămâne aceeași).
 * 409 SLOT_NO_LONGER_AVAILABLE = intervalul a fost luat; rămâi pe listă.
 * 409 OFFER_EXPIRED / NO_ACTIVE_OFFER = oferta nu mai e valabilă.
 */
export async function acceptWaitlistOffer(id: string): Promise<BookingResponse> {
  return apiRequest<BookingResponse>(`/waitlist/${encodeURIComponent(id)}/accept`, "POST");
}

/** Refuză oferta („Păstrez ora”): locul trece la următorul de pe listă. */
export async function declineWaitlistOffer(id: string): Promise<void> {
  await apiRequest<void>(`/waitlist/${encodeURIComponent(id)}/decline`, "POST");
}
