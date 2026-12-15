import { ApiError, apiDownload, apiPutFile, apiRequest } from "./client";

// Sesizările utilizatorului (KAN-110), după contractul backend-ului:
//   POST /facility-reports                – trimite o sesizare (descriere 10–1000 de caractere,
//                                           rezervarea opțională; cel mult 10 în 24 de ore);
//   PUT  /facility-reports/{id}/photo     – fotografia (JPEG / PNG / WebP, cel mult 2 MB),
//                                           doar cât timp sesizarea e „nouă”;
//   GET  /facility-reports?status=        – sesizările mele, cele mai noi primele;
//   GET  /facility-reports/{id}/photo     – fotografia (doar pentru autor și administratori).

export type ReportStatus = "new" | "in_progress" | "resolved";

export type FacilityReport = {
  id: string;
  code: string;
  facilityId: string;
  facilityName: string;
  bookingId: string | null;
  description: string;
  status: ReportStatus;
  hasPhoto: boolean;
  /** Răspunsul administratorului (afișat ca text simplu). */
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
};

export type ReportsPage = { items: FacilityReport[]; page: number; totalPages: number; totalItems: number };

/** Limitele serverului, verificate și în formular. */
export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 1000;
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export function createReport(input: { facilityId: string; bookingId?: string | null; description: string }): Promise<FacilityReport> {
  return apiRequest<FacilityReport>("/facility-reports", "POST", {
    facilityId: input.facilityId,
    ...(input.bookingId ? { bookingId: input.bookingId } : {}),
    description: input.description.trim(),
  });
}

/** Fotografia se trimite ca fișier (corpul cererii = imaginea), cu tipul ei. */
export function uploadReportPhoto(id: string, photo: File): Promise<FacilityReport> {
  return apiPutFile<FacilityReport>(`/facility-reports/${encodeURIComponent(id)}/photo`, photo, photo.type);
}

export function getMyReports(status: ReportStatus | null, page = 1, signal?: AbortSignal): Promise<ReportsPage> {
  const query = new URLSearchParams({ page: String(page), pageSize: "10" });
  if (status) query.set("status", status);
  return apiRequest<ReportsPage>(`/facility-reports?${query.toString()}`, "GET", undefined, {}, { signal });
}

/** Fotografia unei sesizări, ca fișier (cererea are nevoie de token, deci nu merge un simplu <img src>). */
export async function getReportPhoto(id: string): Promise<Blob> {
  const file = await apiDownload(`/facility-reports/${encodeURIComponent(id)}/photo`);
  return file.blob;
}

/** Verifică fotografia înainte de trimitere (tip și mărime), ca pe server. */
export function photoProblem(file: File): string | null {
  if (!PHOTO_TYPES.includes(file.type)) return "Fotografia trebuie să fie JPEG, PNG sau WebP.";
  if (file.size > PHOTO_MAX_BYTES) return "Fotografia are cel mult 2 MB.";
  return null;
}

/** Mesajele pentru erorile serverului; restul păstrează textul primit. */
export function reportErrorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : undefined;
  if (code === "REPORT_LIMIT_REACHED") return "Ai trimis deja 10 sesizări în ultimele 24 de ore. Încearcă mai târziu.";
  if (code === "INVALID_BOOKING") return "Rezervarea aleasă nu este a ta sau nu e la această facilitate.";
  if (code === "PHOTO_TOO_LARGE") return "Fotografia are cel mult 2 MB.";
  if (code === "INVALID_PHOTO") return "Fișierul nu este o imagine JPEG, PNG sau WebP validă.";
  if (code === "REPORT_NOT_EDITABLE") return "Fotografia se poate adăuga doar cât timp sesizarea este nouă.";
  return error instanceof Error && error.message ? error.message : "Sesizarea nu a putut fi trimisă.";
}
