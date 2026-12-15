// Logica formularului „Adaugă / Editează facilitatea” (fără interfață): valorile de
// pornire, conversia dintr-o facilitate existentă, validarea după regulile din
// `FacilityWrite` și mesajele pentru erorile primite de la server.
// Validarea de aici doar ajută administratorul; serverul reverifică totul.

import { ApiError } from "../api/client";
import {
  FACILITY_LIMITS,
  safeImageUrl,
  type AdminFacility,
  type AmenityCode,
  type FacilityInput,
  type SportCode,
} from "./api";

/** Valorile din formular. Prețurile și capacitatea rămân text cât timp se tastează. */
export type FacilityForm = {
  name: string;
  description: string;
  campus: string;
  imageUrl: string;
  sports: SportCode[];
  amenities: AmenityCode[];
  /** Ore întregi: deschiderea 0–22, închiderea 1–23 (ca „HH:00”, cel mult 23:00). */
  openingHour: number;
  closingHour: number;
  capacity: string;
  fullPrice: string;
  reducedPrice: string;
};

export type FacilityFormErrors = Partial<Record<keyof FacilityForm, string>>;

export const OPENING_HOURS = Array.from({ length: 23 }, (_, h) => h); // 00:00–22:00
export const CLOSING_HOURS = Array.from({ length: 23 }, (_, h) => h + 1); // 01:00–23:00

/** 8 → „08:00”. */
export const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

/** Valorile pentru o facilitate nouă (programul obișnuit al bazei: 08:00–21:00). */
export function emptyFacilityForm(): FacilityForm {
  return {
    name: "",
    description: "",
    campus: "Campus USV",
    imageUrl: "",
    sports: [],
    amenities: [],
    openingHour: 8,
    closingHour: 21,
    capacity: "1",
    fullPrice: "",
    reducedPrice: "",
  };
}

/** 12.5 → „12,50”; 40 → „40”. */
function priceText(value: number | null): string {
  if (value === null) return "";
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(".", ",");
}

/** Formularul completat cu datele unei facilități existente (ecranul de editare). */
export function formFromFacility(facility: AdminFacility): FacilityForm {
  return {
    name: facility.name,
    description: facility.description,
    campus: facility.campus,
    imageUrl: facility.imageUrl ?? "",
    sports: facility.sports,
    amenities: facility.amenities,
    openingHour: Number(facility.openingTime.slice(0, 2)),
    closingHour: Number(facility.closingTime.slice(0, 2)),
    capacity: facility.capacity === null ? "1" : String(facility.capacity),
    fullPrice: priceText(facility.fullPrice),
    reducedPrice: priceText(facility.reducedPrice),
  };
}

/** „15”, „15,5” sau „15.50” → 15.5; altfel `null` (cel mult două zecimale, 0–10 000). */
export function parsePrice(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d{1,5}([.,]\d{1,2})?$/.test(trimmed)) return null;
  const amount = Number(trimmed.replace(",", "."));
  return amount <= FACILITY_LIMITS.priceMax ? amount : null;
}

/** Același nume dacă diferă doar prin litere mari, diacritice sau spații (regula backend-ului). */
export function nameKey(name: string) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

/**
 * Are caractere de control (ex. \x00, \x1b)? Nu au ce căuta în texte; descrierea
 * poate avea totuși rânduri noi și tab-uri (`multiline`).
 */
function hasControlChars(value: string, multiline = false) {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (multiline && (char === "\n" || char === "\r" || char === "\t")) continue;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Verifică formularul. Întoarce fie corpul cererii (`FacilityWrite`), fie mesajele
 * de eroare pe câmpuri. `others` = celelalte facilități, pentru numele repetat.
 */
export function validateFacility(
  form: FacilityForm,
  others: AdminFacility[],
): { body: FacilityInput | null; errors: FacilityFormErrors } {
  const errors: FacilityFormErrors = {};
  const L = FACILITY_LIMITS;
  // Un singur rând, cu spațiile strânse, ca la server.
  const name = form.name.split(/\s+/).filter(Boolean).join(" ");
  const campus = form.campus.split(/\s+/).filter(Boolean).join(" ");
  const description = form.description.trim();
  const imageUrl = form.imageUrl.trim();

  if (name.length < L.nameMin || name.length > L.nameMax || hasControlChars(form.name.trim())) {
    errors.name = `Numele are între ${L.nameMin} și ${L.nameMax} caractere.`;
  } else if (others.some((f) => nameKey(f.name) === nameKey(name))) {
    errors.name = "Există deja o facilitate cu acest nume (inclusiv printre cele dezactivate).";
  }
  if (description.length > L.descriptionMax || hasControlChars(description, true)) {
    errors.description = `Descrierea are cel mult ${L.descriptionMax} de caractere.`;
  }
  if (campus && (campus.length < L.campusMin || campus.length > L.campusMax)) {
    errors.campus = `Campusul are între ${L.campusMin} și ${L.campusMax} caractere (gol = „Campus USV”).`;
  }
  if (imageUrl && !safeImageUrl(imageUrl)) {
    errors.imageUrl = "Folosește o adresă web completă, care începe cu https:// (cel mult 500 de caractere).";
  }
  if (form.sports.length === 0) errors.sports = "Alege cel puțin un sport.";
  if (form.closingHour <= form.openingHour) errors.closingHour = "Ora de închidere trebuie să fie după ora de deschidere.";

  const capacity = /^\d{1,2}$/.test(form.capacity.trim()) ? Number(form.capacity.trim()) : NaN;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > L.capacityMax) {
    errors.capacity = `Capacitatea este un număr întreg între 1 și ${L.capacityMax}.`;
  }
  const fullPrice = parsePrice(form.fullPrice);
  const reducedPrice = parsePrice(form.reducedPrice);
  if (fullPrice === null) errors.fullPrice = "Scrie prețul în lei (0–10 000, cel mult două zecimale).";
  if (reducedPrice === null) errors.reducedPrice = "Scrie prețul în lei (0–10 000, cel mult două zecimale).";
  else if (fullPrice !== null && reducedPrice > fullPrice) errors.reducedPrice = "Prețul redus nu poate fi mai mare decât prețul întreg.";

  if (Object.keys(errors).length > 0 || fullPrice === null || reducedPrice === null) return { body: null, errors };
  return {
    body: {
      name,
      description: description || null,
      campus: campus || null,
      imageUrl: imageUrl || null,
      sports: form.sports,
      amenities: form.amenities,
      openingTime: clock(form.openingHour),
      closingTime: clock(form.closingHour),
      capacity,
      fullPrice,
      reducedPrice,
    },
    errors,
  };
}

/**
 * Eroarea de la server, ca mesaj pentru administrator: pe un câmp (ex. numele
 * folosit) sau general (ex. programul care lasă rezervări în afară).
 */
export function describeFacilityError(error: unknown): { field?: keyof FacilityForm; message: string } {
  if (!(error instanceof ApiError)) {
    return { message: error instanceof Error ? error.message : "Facilitatea nu a putut fi salvată." };
  }
  switch (error.code) {
    case "FACILITY_NAME_TAKEN":
      return { field: "name", message: error.message };
    case "INVALID_PRICING":
      return { field: "reducedPrice", message: "Prețul redus nu poate fi mai mare decât prețul întreg." };
    case "FACILITY_HOURS_CONFLICT":
      return { field: "closingHour", message: error.message };
    case "FACILITY_CAPACITY_CONFLICT":
      return { field: "capacity", message: error.message };
    case "FACILITY_HAS_FUTURE_BOOKINGS":
    case "FACILITY_ALREADY_INACTIVE":
      return { message: error.message };
  }
  if (error.status === 403) return { message: "Contul tău nu mai are drepturi de administrator." };
  if (error.status === 404) return { message: "Facilitatea nu mai există. Reîncarcă lista." };
  if (error.status === 400) return { message: `Datele nu au fost acceptate: ${error.message}` };
  return { message: error.message || "Facilitatea nu a putut fi salvată." };
}
