import { ApiError, apiRequest } from "./client";

// Evaluările facilităților (KAN-110), după contractul backend-ului:
//   GET/PUT/DELETE /bookings/{id}/rating – evaluarea proprie a unei rezervări încheiate;
//   GET /facilities/{id}/ratings         – media și evaluările unei facilități (fără autori).
// Reguli pe server: doar titularul, doar după ora de sfârșit, nu pentru o rezervare anulată
// (409 BOOKING_CANCELLED / BOOKING_NOT_FINISHED), nota 1–5, comentariu de cel mult 500 de caractere.

/** Lungimea maximă a comentariului (aceeași limită ca pe server). */
export const MAX_COMMENT = 500;

export type Rating = {
  bookingId: string;
  facilityId: string;
  score: number;
  comment: string | null;
  createdAt: string;
  updatedAt: string;
};

export type RatingSummary = { average: number | null; count: number };

export type FacilityReview = { score: number; comment: string | null; createdAt: string };

export type FacilityReviewsPage = {
  summary: RatingSummary;
  items: FacilityReview[];
  page: number;
  totalPages: number;
  totalItems: number;
};

/** Evaluarea proprie a rezervării, sau `null` dacă încă nu există (404 RATING_NOT_FOUND). */
export async function getMyRating(bookingId: string, signal?: AbortSignal): Promise<Rating | null> {
  try {
    return await apiRequest<Rating>(`/bookings/${encodeURIComponent(bookingId)}/rating`, "GET", undefined, {}, { signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === "RATING_NOT_FOUND") return null;
    throw error;
  }
}

/** Creează sau modifică evaluarea (un comentariu gol se trimite ca „fără comentariu”). */
export async function saveRating(bookingId: string, score: number, comment: string): Promise<Rating> {
  const text = comment.trim().slice(0, MAX_COMMENT);
  return apiRequest<Rating>(`/bookings/${encodeURIComponent(bookingId)}/rating`, "PUT", {
    score,
    comment: text || null,
  });
}

/** Retrage evaluarea. */
export async function deleteRating(bookingId: string): Promise<void> {
  await apiRequest<void>(`/bookings/${encodeURIComponent(bookingId)}/rating`, "DELETE");
}

/** Media și evaluările unei facilități, cele mai noi primele. */
export async function getFacilityReviews(facilityId: string, page = 1, signal?: AbortSignal): Promise<FacilityReviewsPage> {
  const query = new URLSearchParams({ page: String(page), pageSize: "5" });
  return apiRequest<FacilityReviewsPage>(
    `/facilities/${encodeURIComponent(facilityId)}/ratings?${query.toString()}`,
    "GET",
    undefined,
    {},
    { signal },
  );
}

/** „4,5” (o zecimală, cu virgulă). */
export const formatAverage = (value: number) =>
  new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
