// Apelurile zonei de administrare, exact după contractul din Swagger
// (documentat în backend, docs/api.md). Toate rutele sunt sub /admin și sunt
// protejate de backend: fără token → 401, fără rolul `administrator` → 403.
//
// Fiecare răspuns este verificat la sosire: păstrăm doar câmpurile din contract,
// cu tipurile și valorile permise. Datele incomplete sau neașteptate sunt
// ignorate, ca un răspuns greșit (sau modificat) să nu poată strica interfața.

import { apiDownload, apiRequest, apiUpload } from "../api/client";
import { DAY_END_HOUR, DAY_START_HOUR, isValidIsoDate } from "./time";

export type FacilityStatus = "operational" | "under_maintenance" | "university_activity" | "closed";
export type BlockType = "course" | "event" | "maintenance" | "repair";
export type BookingStatus =
  | "in_verification"
  | "confirmed"
  /** Rezervare nouă cu plată: intervalul e ținut cât timp se așteaptă plata (15 minute). */
  | "pending_payment"
  | "rejected"
  | "cancelled"
  | "awaiting_transfer"
  | "completed";

export type ScheduleFacility = {
  facilityId: string;
  name: string;
  status: FacilityStatus;
  statusLabel: string | null;
  note: string | null;
};

export type ScheduleEntry = {
  startTime: string;
  endTime: string;
  title: string;
  facilityId: string;
  facilityName: string | null;
  source: string | null;
  blockType: BlockType;
  activityId: string | null;
  incidentId: string | null;
};

export type ActiveIncident = {
  id: string;
  code: string;
  facilityId: string | null;
  startTime: string | null;
  endTime: string | null;
};

export type AdminSchedule = {
  date: string;
  facilities: ScheduleFacility[];
  entries: ScheduleEntry[];
  activeIncident: ActiveIncident | null;
};

/** Cine a anulat o rezervare (`CancelledBy` din contract). */
export type CancelledBy = "user" | "administrator" | "maintenance" | "university_activity" | "system";
const CANCELLED_BY: readonly CancelledBy[] = ["user", "administrator", "maintenance", "university_activity", "system"];

export type AdminBooking = {
  id: string;
  code: string;
  facilityId: string;
  facilityName: string;
  userName: string | null;
  /** Rolul persoanei (student, professor, external…), dacă serverul îl trimite. */
  userRole: string | null;
  startTime: string;
  endTime: string;
  status: BookingStatus;
  /**
   * Culoarul (1–4) la bazin, dacă serverul îl trimite (câmp opțional, nu e încă în contract).
   * Fără el, orarul împarte rezervările pe culoare în ordinea în care vin.
   */
  lane: number | null;
  /** La rezervările anulate: cine, de ce și când (altfel null). */
  cancelledBy: CancelledBy | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  /** Tariful fixat la creare (`null` la rezervările de dinainte de plăți). */
  priceTier: PriceTier | null;
  /** Prețul rezervării, în lei (`null` = fără preț). */
  price: number | null;
  /** Plata pe scurt (`null` dacă prețul e 0 lei sau rezervarea e de dinainte de plăți). */
  payment: PaymentSummary | null;
};

/** Tariful unei rezervări: una dintre cele 4 ale lunii la preț redus sau preț întreg. */
export type PriceTier = "reduced" | "full";
const PRICE_TIERS: readonly PriceTier[] = ["reduced", "full"];

/** Starea unei plăți (`PaymentStatus` din contract). */
export type PaymentStatus = "pending" | "succeeded" | "failed" | "expired" | "cancelled" | "refunded";
const PAYMENT_STATUSES: readonly PaymentStatus[] = ["pending", "succeeded", "failed", "expired", "cancelled", "refunded"];

/** Plata, pe scurt, în interiorul unei rezervări (`PaymentSummary`). */
export type PaymentSummary = {
  id: string;
  status: PaymentStatus;
  amount: number;
  paidAt: string | null;
  refundedAmount: number | null;
};

/** O sumă `Money` ({ amount, currency: "RON" }) → lei, sau `null` dacă lipsește / e invalidă. */
function moneyOrNull(value: unknown): number | null {
  const amount = isObject(value) ? value.amount : null;
  return typeof amount === "number" && Number.isFinite(amount) && amount >= 0 && amount <= 1_000_000 ? amount : null;
}

function parsePaymentSummary(raw: unknown): PaymentSummary | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const status = oneOf(raw.status, PAYMENT_STATUSES);
  const amount = moneyOrNull(raw.amount);
  if (!id || !status || amount === null) return null;
  return { id, status, amount, paidAt: dateTime(raw.paidAt), refundedAmount: moneyOrNull(raw.refundedAmount) };
}

export type FacilityKind = {
  id: string;
  /** Numele afișat (ex. „Sală de sport”), folosit în formularele de administrare. */
  name: string;
  /** Bazinul: fiecare culoar se rezervă separat. */
  hasLanes: boolean;
  /** Programul facilității, în ore întregi (ex. 8 și 21 pentru 08:00–21:00). */
  openingHour: number;
  closingHour: number;
  /** Câte rezervări acceptă un interval (bazinul: câte una pe culoar). */
  capacity: number;
};

/** Culoarele bazinului, dacă serverul nu trimite capacitatea facilității. */
export const POOL_LANES = 4;

const FACILITY_STATUSES: readonly FacilityStatus[] = ["operational", "under_maintenance", "university_activity", "closed"];
const BLOCK_TYPES: readonly BlockType[] = ["course", "event", "maintenance", "repair"];
const BOOKING_STATUSES: readonly BookingStatus[] = [
  "in_verification",
  "confirmed",
  "pending_payment",
  "rejected",
  "cancelled",
  "awaiting_transfer",
  "completed",
];

// Limite de siguranță: nu afișăm texte sau liste nerezonabil de mari.
const MAX_TEXT = 200;
const MAX_ITEMS = 1000;
const MAX_PAGES = 20;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed.slice(0, MAX_TEXT);
}

/** Id-urile sunt UUID în contract; acceptăm și numere (baza de date actuală). */
function identifier(value: unknown): string | null {
  const id = typeof value === "number" && Number.isInteger(value) ? String(value) : value;
  return typeof id === "string" && ID_PATTERN.test(id) ? id : null;
}

function dateTime(value: unknown): string | null {
  return typeof value === "string" && value.length <= 40 && !Number.isNaN(Date.parse(value)) ? value : null;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value.slice(0, MAX_ITEMS) : [];
}

function validInterval(start: string | null, end: string | null): boolean {
  return start !== null && end !== null && Date.parse(end) > Date.parse(start);
}

function parseScheduleFacility(raw: unknown): ScheduleFacility | null {
  if (!isObject(raw)) return null;
  const facilityId = identifier(raw.facilityId);
  const name = text(raw.name);
  const status = oneOf(raw.status, FACILITY_STATUSES);
  if (!facilityId || !name || !status) return null;
  return { facilityId, name, status, statusLabel: text(raw.statusLabel), note: text(raw.note) };
}

function parseEntry(raw: unknown): ScheduleEntry | null {
  if (!isObject(raw)) return null;
  const startTime = dateTime(raw.startTime);
  const endTime = dateTime(raw.endTime);
  const facilityId = identifier(raw.facilityId);
  const title = text(raw.title);
  const blockType = oneOf(raw.blockType, BLOCK_TYPES);
  if (!validInterval(startTime, endTime) || !facilityId || !title || !blockType) return null;
  return {
    startTime: startTime!,
    endTime: endTime!,
    title,
    facilityId,
    facilityName: text(raw.facilityName),
    source: text(raw.source),
    blockType,
    activityId: identifier(raw.activityId),
    incidentId: identifier(raw.incidentId),
  };
}

function parseIncident(raw: unknown): ActiveIncident | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const code = text(raw.code);
  if (!id || !code) return null;
  return {
    id,
    code,
    facilityId: isObject(raw.facility) ? identifier(raw.facility.id) : null,
    startTime: dateTime(raw.startTime),
    endTime: dateTime(raw.endTime),
  };
}

export function parseAdminSchedule(raw: unknown, requestedDate: string): AdminSchedule {
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru orar.");
  const facilities = list(raw.facilities)
    .map(parseScheduleFacility)
    .filter((f): f is ScheduleFacility => f !== null);
  // Un id de facilitate apare o singură dată (prima apariție câștigă).
  const unique = facilities.filter((f, i) => facilities.findIndex((g) => g.facilityId === f.facilityId) === i);
  return {
    date: isValidIsoDate(raw.date) ? raw.date : requestedDate,
    facilities: unique,
    entries: list(raw.entries)
      .map(parseEntry)
      .filter((e): e is ScheduleEntry => e !== null),
    activeIncident: parseIncident(raw.activeIncident),
  };
}

function parseBooking(raw: unknown): AdminBooking | null {
  if (!isObject(raw) || !isObject(raw.facility)) return null;
  const id = identifier(raw.id);
  const code = text(raw.code);
  const facilityId = identifier(raw.facility.id);
  const facilityName = text(raw.facility.name);
  const startTime = dateTime(raw.startTime);
  const endTime = dateTime(raw.endTime);
  const status = oneOf(raw.status, BOOKING_STATUSES);
  if (!id || !code || !facilityId || !facilityName || !status || !validInterval(startTime, endTime)) return null;
  return {
    id,
    code,
    facilityId,
    facilityName,
    userName: isObject(raw.user) ? text(raw.user.name) : null,
    userRole: isObject(raw.user) ? text(raw.user.role) : null,
    startTime: startTime!,
    endTime: endTime!,
    status,
    lane: typeof raw.lane === "number" && Number.isInteger(raw.lane) && raw.lane >= 1 && raw.lane <= 4 ? raw.lane : null,
    cancelledBy: oneOf(raw.cancelledBy, CANCELLED_BY),
    cancelReason: text(raw.cancelReason),
    cancelledAt: dateTime(raw.cancelledAt),
    priceTier: oneOf(raw.priceTier, PRICE_TIERS),
    price: moneyOrNull(raw.price),
    payment: parsePaymentSummary(raw.payment),
  };
}

function requireDate(date: string) {
  // Nu trimitem niciodată la server o valoare nevalidată.
  if (!isValidIsoDate(date)) throw new Error("Dată invalidă.");
}

/** GET /admin/schedule — cardurile de stare și blocările zilei (cursuri, evenimente, mentenanță). */
export async function getAdminSchedule(date: string, facilityId: string | null, signal?: AbortSignal) {
  requireDate(date);
  const query = new URLSearchParams({ date });
  if (facilityId) query.set("facilityId", facilityId);
  const raw = await apiRequest<unknown>(`/admin/schedule?${query.toString()}`, "GET", undefined, {}, { signal });
  return parseAdminSchedule(raw, date);
}

/**
 * GET /admin/bookings — rezervările dintre două zile, inclusiv (viitoare + istoric),
 * pentru calendarul pe o săptămână din „Orar și incidente”.
 * Anulările nu apar în orar. Paginile se citesc până la MAX_PAGES.
 */
export async function getAdminBookingsForRange(
  from: string,
  to: string,
  facilityId: string | null,
  signal?: AbortSignal,
) {
  requireDate(from);
  requireDate(to);
  if (to < from) throw new Error("Interval de date invalid.");
  const result = new Map<string, AdminBooking>();

  for (const tab of ["upcoming", "history"] as const) {
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const query = new URLSearchParams({ tab, from, to, page: String(page), pageSize: "100" });
      if (facilityId) query.set("facilityId", facilityId);
      const raw = await apiRequest<unknown>(`/admin/bookings?${query.toString()}`, "GET", undefined, {}, { signal });
      if (!isObject(raw)) throw new Error("Răspuns invalid pentru rezervări.");

      for (const item of list(raw.items)) {
        const booking = parseBooking(item);
        if (booking && booking.status !== "cancelled" && booking.status !== "rejected") {
          result.set(booking.id, booking);
        }
      }
      const totalPages = typeof raw.totalPages === "number" ? raw.totalPages : 1;
      if (page >= totalPages) break;
    }
  }
  return [...result.values()];
}

/** Filele paginii „Rezervări” (`tab` din contract). */
export type BookingsTab = "upcoming" | "history" | "cancelled";

/** Filtrele listei de rezervări; toate sunt opționale. */
export type BookingsQuery = {
  tab: BookingsTab;
  /** Nume sau cod rezervare (ex. USV-1020-184). */
  q?: string;
  facilityId?: string | null;
  from?: string | null;
  to?: string | null;
  page: number;
  pageSize: number;
};

/** O pagină din lista de rezervări, cu contoarele pentru file. */
export type BookingsPage = {
  items: AdminBooking[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  /** Contoarele filelor, inclusiv lista de așteptare (null = serverul nu l-a trimis). */
  counts: Record<BookingsTab | "waitlist", number | null>;
};

/** Lungimea maximă a textului căutat (nu trimitem la server texte uriașe). */
export const SEARCH_MAX = 100;

/**
 * GET /admin/bookings — o pagină din lista de rezervări (pagina „Rezervări”).
 * Parametrii sunt verificați înainte de a ajunge în adresă; răspunsul e validat.
 */
export async function getAdminBookingsPage(params: BookingsQuery, signal?: AbortSignal): Promise<BookingsPage> {
  if (!Number.isInteger(params.page) || params.page < 1) throw new Error("Pagină invalidă.");
  const query = filterParams(params);
  query.set("tab", params.tab);
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));

  const raw = await apiRequest<unknown>(`/admin/bookings?${query.toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru rezervări.");
  const counts = isObject(raw.counts) ? raw.counts : {};
  const optionalCount = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null);
  const totalItems = optionalCount(raw.totalItems) ?? 0;
  return {
    items: list(raw.items)
      .map(parseBooking)
      .filter((b): b is AdminBooking => b !== null),
    page: optionalCount(raw.page) ?? params.page,
    pageSize: optionalCount(raw.pageSize) ?? params.pageSize,
    totalItems,
    totalPages: Math.max(1, optionalCount(raw.totalPages) ?? 1),
    counts: {
      upcoming: optionalCount(counts.upcoming),
      history: optionalCount(counts.history),
      cancelled: optionalCount(counts.cancelled),
      waitlist: optionalCount(counts.waitlist),
    },
  };
}

/** „08:00” → 8. Doar ore întregi între 00:00 și 23:00; altfel `null`. */
function wholeHour(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^([01]\d|2[0-3]):00$/.exec(value);
  return match ? Number(match[1]) : null;
}

/**
 * GET /facilities — lista facilităților: care are culoare (bazinul), programul
 * (`openingTime` / `closingTime`) și capacitatea (dacă serverul o trimite).
 */
export async function getFacilityKinds(signal?: AbortSignal): Promise<FacilityKind[]> {
  const raw = await apiRequest<unknown>("/facilities?page=1&pageSize=100", "GET", undefined, {}, { signal });
  if (!isObject(raw)) return [];
  return list(raw.items).flatMap((item) => {
    if (!isObject(item)) return [];
    const id = identifier(item.id);
    if (!id) return [];
    const codes = [...list(item.sports), ...list(item.amenities)]
      .map((entry) => (isObject(entry) ? entry.code : null))
      .filter((code): code is string => typeof code === "string");
    const name = text(item.name) ?? "Facilitate";
    const hasLanes = codes.includes("swimming") || codes.includes("swim_lanes");
    // Programul trimis de server; dacă lipsește sau e invalid, programul obișnuit.
    const opening = wholeHour(item.openingTime);
    const closing = wholeHour(item.closingTime);
    const validHours = opening !== null && closing !== null && closing > opening;
    const capacity =
      typeof item.capacity === "number" && Number.isInteger(item.capacity) && item.capacity >= 1 && item.capacity <= 50
        ? item.capacity
        : hasLanes
          ? POOL_LANES
          : 1;
    return [
      {
        id,
        name,
        hasLanes,
        openingHour: validHours ? opening : DAY_START_HOUR,
        closingHour: validHours ? closing : DAY_END_HOUR,
        capacity,
      },
    ];
  });
}

// ===========================================================================
// Activități USV (cursuri și evenimente) — /admin/activities
// ===========================================================================

export type ActivityType = "course" | "event";
const ACTIVITY_TYPES: readonly ActivityType[] = ["course", "event"];

export const ACTIVITY_TYPE_LABEL: Record<ActivityType, string> = {
  course: "Curs universitar",
  event: "Eveniment USV",
};

/** Corpul pentru creare / editare / previzualizare (`ActivityCreate` din contract). */
export type ActivityInput = {
  name: string;
  type: ActivityType;
  facilityId: string;
  organizer: string;
  startTime: string;
  endTime: string;
  recurrence: { frequency: "none" | "weekly"; until: string | null };
  calendarMessage: string;
  resolveConflicts?: boolean;
};

export type Activity = {
  id: string;
  code: string | null;
  name: string;
  type: ActivityType;
  facilityId: string;
  organizer: string;
  startTime: string;
  endTime: string;
  recurrence: { frequency: "none" | "weekly"; until: string | null };
  calendarMessage: string;
  status: "published" | "cancelled";
};

export type AffectedBooking = {
  id: string;
  code: string;
  userName: string | null;
  userRole: string | null;
  startTime: string;
  endTime: string;
  quotaWillBeRefunded: boolean;
};

export type ActivityPreview = {
  available: boolean;
  affectedBookings: AffectedBooking[];
  overlappingActivities: Activity[];
  message: string | null;
};

function parseRecurrence(raw: unknown): Activity["recurrence"] {
  if (!isObject(raw)) return { frequency: "none", until: null };
  const frequency = oneOf(raw.frequency, ["none", "weekly"] as const) ?? "none";
  return { frequency, until: isValidIsoDate(raw.until) ? raw.until : null };
}

export function parseActivity(raw: unknown): Activity | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const name = text(raw.name);
  const type = oneOf(raw.type, ACTIVITY_TYPES);
  const facilityId = identifier(raw.facilityId);
  const startTime = dateTime(raw.startTime);
  const endTime = dateTime(raw.endTime);
  if (!id || !name || !type || !facilityId || !validInterval(startTime, endTime)) return null;
  return {
    id,
    code: text(raw.code),
    name,
    type,
    facilityId,
    organizer: text(raw.organizer) ?? "",
    startTime: startTime!,
    endTime: endTime!,
    recurrence: parseRecurrence(raw.recurrence),
    calendarMessage: text(raw.calendarMessage) ?? "",
    status: oneOf(raw.status, ["published", "cancelled"] as const) ?? "published",
  };
}

/** Rezervare afectată: din `Booking` (activități) sau din lista de impact a incidentelor. */
function parseAffected(raw: unknown): AffectedBooking | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.bookingId ?? raw.id);
  const code = text(raw.code);
  const startTime = dateTime(raw.startTime);
  const endTime = dateTime(raw.endTime);
  if (!id || !code || !validInterval(startTime, endTime)) return null;
  const user = isObject(raw.user) ? raw.user : null;
  return {
    id,
    code,
    userName: text(raw.userName) ?? (user ? text(user.name) : null),
    userRole: text(raw.userRole) ?? (user ? text(user.role) : null),
    startTime: startTime!,
    endTime: endTime!,
    quotaWillBeRefunded: raw.quotaWillBeRefunded === true,
  };
}

function parseActivityPreview(raw: unknown): ActivityPreview {
  if (!isObject(raw)) throw new Error("Răspuns invalid la verificarea intervalului.");
  return {
    available: raw.available === true,
    affectedBookings: list(raw.affectedBookings).map(parseAffected).filter((b): b is AffectedBooking => b !== null),
    overlappingActivities: list(raw.overlappingActivities).map(parseActivity).filter((a): a is Activity => a !== null),
    message: text(raw.message),
  };
}

/** POST /admin/activities/preview — verifică intervalul fără să salveze nimic. */
export async function previewActivity(input: ActivityInput, signal?: AbortSignal) {
  return parseActivityPreview(
    await apiRequest<unknown>("/admin/activities/preview", "POST", input, {}, { signal }),
  );
}

/** POST /admin/activities — publică activitatea (201). */
export async function createActivity(input: ActivityInput) {
  const activity = parseActivity(await apiRequest<unknown>("/admin/activities", "POST", input));
  if (!activity) throw new Error("Răspuns invalid la publicarea activității.");
  return activity;
}

/** Id-ul ajunge în adresa cererii: îl verificăm și îl codificăm (fără „../” sau „?”). */
function idPath(id: string): string {
  if (!identifier(id)) throw new Error("Identificator invalid.");
  return encodeURIComponent(id);
}

/** GET /admin/activities/{activityId} — detaliile unei activități. */
export async function getActivity(id: string, signal?: AbortSignal) {
  const activity = parseActivity(
    await apiRequest<unknown>(`/admin/activities/${idPath(id)}`, "GET", undefined, {}, { signal }),
  );
  if (!activity) throw new Error("Răspuns invalid pentru activitate.");
  return activity;
}

/**
 * PUT /admin/activities/{activityId} — salvează modificările.
 * Serverul reverifică intervalul: 409 dacă se suprapune cu rezervări (se poate
 * retrimite cu `resolveConflicts: true`) sau cu alte activități.
 */
export async function updateActivity(id: string, input: ActivityInput) {
  const activity = parseActivity(await apiRequest<unknown>(`/admin/activities/${idPath(id)}`, "PUT", input));
  if (!activity) throw new Error("Răspuns invalid la salvarea activității.");
  return activity;
}

/** Ce anulăm la o activitate: o singură apariție sau toată seria săptămânală. */
export type CancelScope = "this_occurrence" | "series";

/**
 * DELETE /admin/activities/{activityId}?scope=… — anulează activitatea (204).
 * Serverul eliberează numai intervalele viitoare și informează organizatorul.
 */
export async function cancelActivity(id: string, scope: CancelScope) {
  await apiRequest<unknown>(`/admin/activities/${idPath(id)}?scope=${scope}`, "DELETE");
}

// ===========================================================================
// Incidente / blocări de mentenanță — /admin/incidents
// ===========================================================================

export type IncidentType = "urgent_cleaning" | "scheduled_cleaning" | "repair" | "equipment_failure" | "maintenance";
export const INCIDENT_TYPES: readonly IncidentType[] = [
  "urgent_cleaning",
  "scheduled_cleaning",
  "repair",
  "equipment_failure",
  "maintenance",
];
/** Etichetele din lista „Motivul blocării”. */
export const INCIDENT_TYPE_LABEL: Record<IncidentType, string> = {
  urgent_cleaning: "Mentenanță · igienizare urgentă",
  scheduled_cleaning: "Mentenanță · igienizare programată",
  repair: "Reparație",
  equipment_failure: "Defecțiune echipament",
  maintenance: "Mentenanță generală",
};

/**
 * Canalele prin care sunt anunțate persoanele afectate: doar în aplicație și pe e-mail.
 * Alte valori primite de la server (ex. `sms`, `push`) sunt ignorate la validare.
 */
export type Channel = "email" | "in_app";
const CHANNELS: readonly Channel[] = ["in_app", "email"];
export const CHANNEL_LABEL: Record<Channel, string> = { in_app: "În aplicație", email: "E-mail" };

/** Corpul pentru previzualizare și creare (`IncidentCreate` din contract). */
export type IncidentInput = {
  facilityId: string;
  type: IncidentType;
  publicReason: string;
  startTime: string;
  endTime: string;
  notifyChannels: Channel[];
};

/** Un incident (`Incident` din contract), cu valorile verificate. */
export type Incident = {
  id: string;
  code: string;
  facilityId: string | null;
  facilityName: string | null;
  type: IncidentType | null;
  status: "active" | "reopened_early" | "closed";
  publicReason: string;
  startTime: string;
  endTime: string;
  reopenedAt: string | null;
  affectedBookings: number;
  quotasRefunded: number;
  notifiedUsers: number;
  pendingNotifications: number;
};

/** Impactul calculat de server înainte de confirmare (`IncidentPreview`). */
export type IncidentPreview = {
  affectedBookings: AffectedBooking[];
  affectedCount: number;
  quotaRefunds: number;
  waitlistInformed: number;
};

/** Număr întreg ≥ 0; orice altceva devine 0. */
const count = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0);

export function parseIncidentRecord(raw: unknown): Incident | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const code = text(raw.code);
  const status = oneOf(raw.status, ["active", "reopened_early", "closed"] as const);
  const startTime = dateTime(raw.startTime);
  const endTime = dateTime(raw.endTime);
  if (!id || !code || !status || !validInterval(startTime, endTime)) return null;
  const facility = isObject(raw.facility) ? raw.facility : null;
  return {
    id,
    code,
    facilityId: facility ? identifier(facility.id) : null,
    facilityName: facility ? text(facility.name) : null,
    type: oneOf(raw.type, INCIDENT_TYPES),
    status,
    publicReason: text(raw.publicReason) ?? "",
    startTime: startTime!,
    endTime: endTime!,
    reopenedAt: dateTime(raw.reopenedAt),
    affectedBookings: count(raw.affectedBookings),
    quotasRefunded: count(raw.quotasRefunded),
    notifiedUsers: count(raw.notifiedUsers),
    pendingNotifications: count(raw.pendingNotifications),
  };
}

function parseIncidentPreview(raw: unknown): IncidentPreview {
  if (!isObject(raw)) throw new Error("Răspuns invalid la calculul impactului.");
  const affected = list(raw.affectedBookings)
    .map(parseAffected)
    .filter((b): b is AffectedBooking => b !== null);
  return {
    affectedBookings: affected,
    affectedCount: typeof raw.affectedCount === "number" ? count(raw.affectedCount) : affected.length,
    quotaRefunds: count(raw.quotaRefunds),
    waitlistInformed: count(raw.waitlistInformed),
  };
}

/** Păstrăm doar canalele cunoscute, fără dubluri. */
function cleanChannels(channels: Channel[]) {
  return CHANNELS.filter((c) => channels.includes(c));
}

/**
 * POST /admin/incidents/preview — „Ciornă”: calculează impactul blocării
 * (rezervări anulate, cote restituite) fără să modifice nimic.
 */
export async function previewIncident(input: IncidentInput, signal?: AbortSignal) {
  const body = { ...input, notifyChannels: cleanChannels(input.notifyChannels) };
  return parseIncidentPreview(await apiRequest<unknown>("/admin/incidents/preview", "POST", body, {}, { signal }));
}

/**
 * POST /admin/incidents — aplică blocarea. Serverul cere `confirmed: true`
 * (confirmarea explicită a administratorului) și reverifică impactul.
 */
export async function createIncident(input: IncidentInput) {
  const body = { ...input, notifyChannels: cleanChannels(input.notifyChannels), confirmed: true };
  const incident = parseIncidentRecord(await apiRequest<unknown>("/admin/incidents", "POST", body));
  if (!incident) throw new Error("Răspuns invalid la aplicarea blocării.");
  return incident;
}

/** GET /admin/incidents?status=active&from=&to= — incidentele active dintr-o zi. */
export async function getActiveIncidents(date: string, signal?: AbortSignal) {
  if (!isValidIsoDate(date)) throw new Error("Dată invalidă.");
  const query = new URLSearchParams({ status: "active", from: date, to: date, page: "1", pageSize: "20" });
  const raw = await apiRequest<unknown>(`/admin/incidents?${query.toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru incidente.");
  return list(raw.items)
    .map(parseIncidentRecord)
    .filter((i): i is Incident => i !== null);
}

/** O intrare din jurnalul incidentului (`AuditLogEntry`), cu valorile verificate. */
export type LogEntry = {
  id: string;
  occurredAt: string;
  title: string;
  description: string | null;
  actorName: string | null;
};

function parseLogEntry(raw: unknown): LogEntry | null {
  if (!isObject(raw)) return null;
  const occurredAt = dateTime(raw.occurredAt);
  const title = text(raw.title);
  if (!occurredAt || !title) return null;
  return {
    id: identifier(raw.id) ?? `${occurredAt}-${title}`,
    occurredAt,
    title,
    description: text(raw.description),
    actorName: isObject(raw.actor) ? text(raw.actor.name) : null,
  };
}

/** GET /admin/incidents/{incidentId} — detaliile unui incident. */
export async function getIncident(id: string, signal?: AbortSignal) {
  const incident = parseIncidentRecord(
    await apiRequest<unknown>(`/admin/incidents/${idPath(id)}`, "GET", undefined, {}, { signal }),
  );
  if (!incident) throw new Error("Răspuns invalid pentru incident.");
  return incident;
}

/** GET /admin/incidents/{incidentId}/log — jurnalul incidentului, în ordine cronologică. */
export async function getIncidentLog(id: string, signal?: AbortSignal) {
  const raw = await apiRequest<unknown>(`/admin/incidents/${idPath(id)}/log`, "GET", undefined, {}, { signal });
  return list(raw)
    .map(parseLogEntry)
    .filter((e): e is LogEntry => e !== null)
    .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
}

/**
 * POST /admin/incidents/{incidentId}/reopen — deblocare anticipată.
 * Se trimite doar după ce administratorul a confirmat siguranța (`safetyConfirmed: true`).
 * Rezervările anulate nu se reactivează; doar intervalele rămase redevin libere.
 */
export async function reopenIncident(id: string, reopenFrom: string) {
  const incident = parseIncidentRecord(
    await apiRequest<unknown>(`/admin/incidents/${idPath(id)}/reopen`, "POST", { reopenFrom, safetyConfirmed: true }),
  );
  if (!incident) throw new Error("Răspuns invalid la deblocare.");
  return incident;
}

// ===========================================================================
// Detaliile unei rezervări (vederea de administrator) — /admin/bookings/{id}
// ===========================================================================


/** Cota lunară a utilizatorului (`Quota` din contract). */
export type UserQuota = {
  month: string;
  /** Rezervări incluse pe lună; null = nu se aplică (profesori, externi). */
  included: number | null;
  used: number;
  remaining: number | null;
  resetsOn: string | null;
  limitReached: boolean;
  appliesTo: "student" | "professor_unlimited" | "external_none" | null;
};

export type BookingDetails = AdminBooking & {
  usesIncludedQuota: boolean;
  quotaRefunded: boolean;
  createdAt: string | null;
  quota: UserQuota | null;
};

function parseQuota(raw: unknown): UserQuota | null {
  if (!isObject(raw)) return null;
  const month = typeof raw.month === "string" && /^\d{4}-\d{2}$/.test(raw.month) ? raw.month : null;
  if (!month) return null;
  const nullableCount = (value: unknown) => (value === null || value === undefined ? null : count(value));
  return {
    month,
    included: nullableCount(raw.included),
    used: count(raw.used),
    remaining: nullableCount(raw.remaining),
    resetsOn: isValidIsoDate(raw.resetsOn) ? raw.resetsOn : null,
    limitReached: raw.limitReached === true,
    appliesTo: oneOf(raw.appliesTo, ["student", "professor_unlimited", "external_none"] as const),
  };
}

/** GET /admin/bookings/{bookingId} — rezervarea și cota lunară a utilizatorului. */
export async function getAdminBooking(id: string, signal?: AbortSignal): Promise<BookingDetails> {
  const raw = await apiRequest<unknown>(`/admin/bookings/${idPath(id)}`, "GET", undefined, {}, { signal });
  const booking = parseBooking(raw);
  if (!booking || !isObject(raw)) throw new Error("Răspuns invalid pentru rezervare.");
  return {
    ...booking,
    usesIncludedQuota: raw.usesIncludedQuota === true,
    quotaRefunded: raw.quotaRefunded === true,
    createdAt: dateTime(raw.createdAt),
    quota: parseQuota(raw.userQuota),
  };
}

/** Limitele motivului de anulare (contract: 3–300 de caractere). */
export const CANCEL_REASON_MIN = 3;
export const CANCEL_REASON_MAX = 300;

/** Rezultatul anulării administrative (`CancelResult` din contract). */
export type CancelResult = {
  /** Cota a fost restituită (doar la studenți). */
  quotaRestored: boolean;
  /** Câte persoane de pe lista de așteptare au fost anunțate că s-a eliberat locul. */
  waitlistNotified: number;
  /** Rambursarea integrală a plății, dacă rezervarea fusese plătită. */
  refund: Refund | null;
};

/**
 * POST /admin/bookings/{bookingId}/cancel — anulare administrativă.
 * Motivul e obligatoriu și ajunge la persoana afectată în notificare; serverul
 * eliberează intervalul, restituie cota și înregistrează acțiunea în jurnal.
 * 409 = rezervarea nu mai este activă.
 */
export async function cancelAdminBooking(id: string, reason: string): Promise<CancelResult> {
  const trimmed = reason.trim();
  if (trimmed.length < CANCEL_REASON_MIN || trimmed.length > CANCEL_REASON_MAX) {
    throw new Error(`Motivul trebuie să aibă între ${CANCEL_REASON_MIN} și ${CANCEL_REASON_MAX} de caractere.`);
  }
  const raw = await apiRequest<unknown>(`/admin/bookings/${idPath(id)}/cancel`, "POST", { reason: trimmed });
  if (!isObject(raw)) throw new Error("Răspuns invalid la anularea rezervării.");
  return {
    quotaRestored: raw.quotaRestored === true,
    waitlistNotified: count(raw.waitlistNotified),
    refund: parseRefund(raw.refund),
  };
}

// ===========================================================================
// Lista de așteptare (vedere administrator) — GET /admin/waitlist
// ===========================================================================

/** Starea unei înscrieri (`WaitlistStatus` din contract). */
export type WaitlistStatus = "active" | "offered" | "fulfilled" | "declined" | "expired" | "cancelled";
const WAITLIST_STATUSES: readonly WaitlistStatus[] = ["active", "offered", "fulfilled", "declined", "expired", "cancelled"];

/** O înscriere pe lista de așteptare, cu valorile verificate. */
export type WaitlistItem = {
  id: string;
  facilityId: string | null;
  facilityName: string;
  userName: string | null;
  startTime: string;
  endTime: string;
  /** Poziția în coada intervalului (1 = următorul care primește oferta). */
  position: number | null;
  status: WaitlistStatus;
  /** Mutare: rezervarea care ar fi înlocuită dacă oferta e acceptată (altfel null). */
  replaceBookingId: string | null;
  offerExpiresAt: string | null;
  createdAt: string | null;
};

export type WaitlistPage = {
  items: WaitlistItem[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

function parseWaitlistItem(raw: unknown): WaitlistItem | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const startTime = dateTime(raw.startTime);
  const endTime = dateTime(raw.endTime);
  const status = oneOf(raw.status, WAITLIST_STATUSES);
  if (!id || !status || !validInterval(startTime, endTime)) return null;
  const facility = isObject(raw.facility) ? raw.facility : null;
  const position = typeof raw.position === "number" && Number.isInteger(raw.position) && raw.position >= 1 ? raw.position : null;
  return {
    id,
    facilityId: facility ? identifier(facility.id) : null,
    facilityName: (facility && text(facility.name)) ?? "Facilitate",
    userName: isObject(raw.user) ? text(raw.user.name) : null,
    startTime: startTime!,
    endTime: endTime!,
    position,
    status,
    replaceBookingId: identifier(raw.replaceBookingId),
    offerExpiresAt: dateTime(raw.offerExpiresAt),
    createdAt: dateTime(raw.createdAt),
  };
}

/** Filtrele listei de așteptare (aceleași ca la rezervări, fără filă). */
export type WaitlistQuery = Omit<BookingsQuery, "tab">;

/** Parametrii comuni (q, facilitate, perioadă), verificați înainte de a ajunge în adresă. */
function filterParams(params: { q?: string; facilityId?: string | null; from?: string | null; to?: string | null }) {
  const query = new URLSearchParams();
  const q = params.q?.trim() ?? "";
  if (q) query.set("q", q.slice(0, SEARCH_MAX));
  if (params.facilityId) {
    if (!identifier(params.facilityId)) throw new Error("Facilitate invalidă.");
    query.set("facilityId", params.facilityId);
  }
  if (params.from) {
    requireDate(params.from);
    query.set("from", params.from);
  }
  if (params.to) {
    requireDate(params.to);
    query.set("to", params.to);
  }
  return query;
}

/** GET /admin/waitlist — o pagină din lista de așteptare. */
export async function getAdminWaitlistPage(params: WaitlistQuery, signal?: AbortSignal): Promise<WaitlistPage> {
  if (!Number.isInteger(params.page) || params.page < 1) throw new Error("Pagină invalidă.");
  const query = filterParams(params);
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));
  const raw = await apiRequest<unknown>(`/admin/waitlist?${query.toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru lista de așteptare.");
  const totalItems = count(raw.totalItems);
  return {
    items: list(raw.items)
      .map(parseWaitlistItem)
      .filter((w): w is WaitlistItem => w !== null),
    page: count(raw.page) || params.page,
    pageSize: count(raw.pageSize) || params.pageSize,
    totalItems,
    totalPages: Math.max(1, count(raw.totalPages)),
  };
}

// ===========================================================================
// Exporturi
// ===========================================================================

/**
 * GET /admin/bookings/export — fișierul CSV al unei file (Viitoare / Istoric / Anulate),
 * cu perioada și facilitatea alese. Contractul nu are căutare (`q`) la export.
 */
export async function exportBookings(params: { tab: BookingsTab; facilityId?: string | null; from?: string | null; to?: string | null }) {
  const query = filterParams(params);
  query.set("tab", params.tab);
  query.set("format", "csv");
  return apiDownload(`/admin/bookings/export?${query.toString()}`);
}

/** Câte înscrieri pune cel mult în fișierul listei de așteptare (50 de pagini × 100). */
const WAITLIST_EXPORT_PAGES = 50;

/**
 * Lista de așteptare nu are export pe server, așa că o citim pagină cu pagină
 * (cu toate filtrele, inclusiv căutarea) și o întoarcem completă, pentru CSV.
 */
export async function getAllWaitlist(params: Omit<WaitlistQuery, "page" | "pageSize">) {
  const all: WaitlistItem[] = [];
  for (let page = 1; page <= WAITLIST_EXPORT_PAGES; page += 1) {
    const result = await getAdminWaitlistPage({ ...params, page, pageSize: 100 });
    all.push(...result.items);
    if (page >= result.totalPages) break;
  }
  return all;
}

// ===========================================================================
// Utilizatori (directorul de administrare) — GET /admin/users
// ===========================================================================

/** Categoria (rolul) unui utilizator; vine din SSO și nu se atribuie manual. */
export type UserRole = "student" | "professor" | "external" | "administrator";
export const USER_ROLES: readonly UserRole[] = ["student", "professor", "external", "administrator"];

/** Starea accesului unui cont. */
export type AccessStatus = "active" | "suspended" | "unverified";
export const ACCESS_STATUSES: readonly AccessStatus[] = ["active", "suspended", "unverified"];

/** Un rând din director (`AdminUserRow` din contract), cu valorile verificate. */
export type UserRow = {
  id: string;
  name: string;
  email: string | null;
  role: UserRole | null;
  /** Textul „Verificare / acces” trimis de server (ex. „SSO USV · activ”). */
  verification: string | null;
  quotaLabel: string | null;
};

/** Totalurile pentru cele 4 carduri de sus (toată comunitatea, nu doar filtrele alese). */
export type UserTotals = { total: number | null; students: number | null; professors: number | null; external: number | null };

export type UsersPage = {
  items: UserRow[];
  totals: UserTotals;
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

function parseUserRow(raw: unknown): UserRow | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const name = text(raw.name);
  if (!id || !name) return null;
  return {
    id,
    name,
    email: text(raw.email),
    role: oneOf(raw.role, USER_ROLES),
    verification: text(raw.verification),
    quotaLabel: text(raw.quotaLabel),
  };
}

/**
 * GET /admin/users — o pagină din director, cu căutare (nume sau e-mail), filtre pe
 * categorie și stare de acces. Parametrii sunt verificați înainte de a ajunge în adresă.
 */
export async function getAdminUsers(
  params: { q?: string; role?: UserRole | null; accessStatus?: AccessStatus | null; page: number; pageSize: number },
  signal?: AbortSignal,
): Promise<UsersPage> {
  if (!Number.isInteger(params.page) || params.page < 1) throw new Error("Pagină invalidă.");
  const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
  const q = params.q?.trim() ?? "";
  if (q) query.set("q", q.slice(0, SEARCH_MAX));
  if (params.role) {
    if (!USER_ROLES.includes(params.role)) throw new Error("Categorie invalidă.");
    query.set("role", params.role);
  }
  if (params.accessStatus) {
    if (!ACCESS_STATUSES.includes(params.accessStatus)) throw new Error("Stare de acces invalidă.");
    query.set("accessStatus", params.accessStatus);
  }

  const raw = await apiRequest<unknown>(`/admin/users?${query.toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru utilizatori.");
  const totals = isObject(raw.totals) ? raw.totals : {};
  const optional = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null);
  return {
    items: list(raw.items)
      .map(parseUserRow)
      .filter((u): u is UserRow => u !== null),
    totals: {
      total: optional(totals.total),
      students: optional(totals.students),
      professors: optional(totals.professors),
      external: optional(totals.external),
    },
    page: count(raw.page) || params.page,
    pageSize: count(raw.pageSize) || params.pageSize,
    totalItems: count(raw.totalItems),
    totalPages: Math.max(1, count(raw.totalPages)),
  };
}

/** GET /admin/users/export — toți utilizatorii, fișier CSV (contractul nu are filtre la export). */
export async function exportUsers() {
  return apiDownload("/admin/users/export?format=csv");
}


// ===========================================================================
// Profilul unui utilizator — GET /admin/users/{userId}, GET /admin/users/{userId}/bookings
// ===========================================================================

/** De unde vine identitatea: SSO-ul USV sau un e-mail confirmat (public extern). */
export type IdentitySource = "sso" | "external_email";

/**
 * Profilul văzut de administrator (`User` + `quota` + `lastLoginAt` din contract).
 * Backend-ul trimite doar datele necesare gestiunii bazei sportive (telefonul e mascat)
 * și înregistrează în jurnal fiecare deschidere a profilului.
 */
export type UserProfile = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  /** Telefonul, deja mascat de server (ex. „07•• ••• 214”). */
  mobileNumber: string | null;
  /** Doar la studenți. */
  faculty: string | null;
  /** Doar la cadrele didactice. */
  department: string | null;
  campus: string | null;
  identitySource: IdentitySource | null;
  /** Acces prioritar USV (studenți și cadre didactice). */
  priority: boolean;
  accessStatus: AccessStatus | null;
  quota: UserQuota | null;
  lastLoginAt: string | null;
};

function parseUserProfile(raw: unknown): UserProfile | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const name = text(raw.name);
  const email = text(raw.email);
  const role = oneOf(raw.role, USER_ROLES);
  // Câmpurile obligatorii din contract (id, name, email, role); fără ele nu afișăm profilul.
  if (!id || !name || !email || !role) return null;
  return {
    id,
    name,
    email,
    role,
    mobileNumber: text(raw.mobileNumber),
    faculty: text(raw.faculty),
    department: text(raw.department),
    campus: text(raw.campus),
    identitySource: oneOf(raw.identitySource, ["sso", "external_email"] as const),
    priority: raw.priority === true,
    accessStatus: oneOf(raw.accessStatus, ACCESS_STATUSES),
    quota: parseQuota(raw.quota),
    lastLoginAt: dateTime(raw.lastLoginAt),
  };
}

/** GET /admin/users/{userId} — profilul unui utilizator. 404 = utilizatorul nu există. */
export async function getAdminUser(id: string, signal?: AbortSignal): Promise<UserProfile> {
  const raw = await apiRequest<unknown>(`/admin/users/${idPath(id)}`, "GET", undefined, {}, { signal });
  const profile = parseUserProfile(raw);
  // Un profil cu alt id decât cel cerut nu se afișează (răspuns greșit sau modificat).
  if (!profile || profile.id !== id) throw new Error("Răspuns invalid pentru profilul utilizatorului.");
  return profile;
}

export type UserBookingsPage = {
  items: AdminBooking[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

/** GET /admin/users/{userId}/bookings — o pagină din rezervările unui utilizator. */
export async function getAdminUserBookings(
  id: string,
  params: { page: number; pageSize: number },
  signal?: AbortSignal,
): Promise<UserBookingsPage> {
  if (!Number.isInteger(params.page) || params.page < 1) throw new Error("Pagină invalidă.");
  if (!Number.isInteger(params.pageSize) || params.pageSize < 1 || params.pageSize > 100) throw new Error("Paginare invalidă.");
  const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
  const raw = await apiRequest<unknown>(`/admin/users/${idPath(id)}/bookings?${query.toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru rezervările utilizatorului.");
  return {
    items: list(raw.items)
      .map(parseBooking)
      .filter((b): b is AdminBooking => b !== null),
    page: count(raw.page) || params.page,
    pageSize: count(raw.pageSize) || params.pageSize,
    totalItems: count(raw.totalItems),
    totalPages: Math.max(1, count(raw.totalPages)),
  };
}

// ===========================================================================
// Jurnalul de acțiuni — GET /admin/audit-log (fila „Activitate” din profil)
// ===========================================================================

/** Tipurile de evenimente din jurnal (`AuditEventType` din contract). */
export type AuditEventType =
  | "maintenance_closure"
  | "booking_cancelled"
  | "quota_refunded"
  | "notification_sent"
  | "notification_failed"
  | "notification_retried"
  | "reservation_confirmed"
  | "activity_created"
  | "activity_updated"
  | "activity_cancelled"
  | "facility_reopened"
  | "user_access_changed"
  | "user_profile_viewed"
  // Tipuri noi pe server (administrarea facilităților și preferințele, KAN-82 / KAN-83).
  | "facility_created"
  | "facility_updated"
  | "facility_deactivated"
  | "preferences_updated"
  // Plățile, eliberarea anticipată (KAN-40) și sesizările (KAN-109).
  | "payment_succeeded"
  | "payment_failed"
  | "payment_refunded"
  | "booking_released_early"
  | "report_status_changed";
export const AUDIT_EVENT_TYPES: readonly AuditEventType[] = [
  "maintenance_closure",
  "booking_cancelled",
  "quota_refunded",
  "notification_sent",
  "notification_failed",
  "notification_retried",
  "reservation_confirmed",
  "activity_created",
  "activity_updated",
  "activity_cancelled",
  "facility_reopened",
  "user_access_changed",
  "user_profile_viewed",
  "facility_created",
  "facility_updated",
  "facility_deactivated",
  "preferences_updated",
  "payment_succeeded",
  "payment_failed",
  "payment_refunded",
  "booking_released_early",
  "report_status_changed",
];

/** Denumirea fiecărui tip de eveniment (filtrul „Tip” și intrările fără titlu). */
export const AUDIT_EVENT_LABEL: Record<AuditEventType, string> = {
  maintenance_closure: "Închidere de mentenanță",
  booking_cancelled: "Rezervare anulată",
  quota_refunded: "Cotă restituită",
  notification_sent: "Notificare trimisă",
  notification_failed: "Notificare eșuată",
  notification_retried: "Notificare retrimisă",
  reservation_confirmed: "Rezervare confirmată",
  activity_created: "Activitate adăugată",
  activity_updated: "Activitate modificată",
  activity_cancelled: "Activitate anulată",
  facility_reopened: "Facilitate redeschisă",
  user_access_changed: "Acces modificat",
  user_profile_viewed: "Profil consultat",
  facility_created: "Facilitate adăugată",
  facility_updated: "Facilitate actualizată",
  facility_deactivated: "Facilitate dezactivată",
  preferences_updated: "Preferințe actualizate",
  payment_succeeded: "Plată reușită",
  payment_failed: "Plată eșuată",
  payment_refunded: "Plată rambursată",
  booking_released_early: "Rezervare eliberată anticipat",
  report_status_changed: "Sesizare actualizată",
};

/**
 * Tipurile de evenimente pe grupe, pentru filtrul „Tip” din jurnal (o listă lungă e mai ușor
 * de parcurs așa). Fiecare tip apare o singură dată; ordinea grupelor urmează meniul.
 */
export const AUDIT_EVENT_GROUPS: readonly { label: string; types: readonly AuditEventType[] }[] = [
  { label: "Rezervări", types: ["reservation_confirmed", "booking_cancelled", "booking_released_early", "quota_refunded"] },
  { label: "Plăți", types: ["payment_succeeded", "payment_failed", "payment_refunded"] },
  { label: "Orar și incidente", types: ["activity_created", "activity_updated", "activity_cancelled", "maintenance_closure", "facility_reopened"] },
  { label: "Facilități și sesizări", types: ["facility_created", "facility_updated", "facility_deactivated", "report_status_changed"] },
  { label: "Notificări", types: ["notification_sent", "notification_failed", "notification_retried"] },
  { label: "Utilizatori și cont", types: ["user_access_changed", "user_profile_viewed", "preferences_updated"] },
];

/** Evenimentele care arată o problemă sau o pierdere (rezultatul lor apare cu roșu în jurnal). */
const NEGATIVE_EVENTS: readonly AuditEventType[] = [
  "booking_cancelled",
  "notification_failed",
  "facility_deactivated",
  "payment_failed",
  "payment_refunded",
];

/** Culoarea textului „Rezultat” pentru un tip de eveniment (`neutral` = culoarea obișnuită). */
export function auditResultTone(type: AuditEventType | null, neutral: string): string {
  return type && NEGATIVE_EVENTS.includes(type) ? "text-[#ac443c]" : neutral;
}

/** O intrare din jurnal (`AuditLogEntry` din contract), cu valorile verificate. */
export type AuditEntry = {
  id: string;
  occurredAt: string;
  type: AuditEventType | null;
  title: string | null;
  description: string | null;
  actorName: string | null;
  /** Facilitatea implicată, dacă există. */
  facilityId: string | null;
  /** Codul obiectului afectat (ex. „USV-1126-184”, „INC-204”). */
  reference: string | null;
  result: string | null;
};

export type AuditPage = {
  items: AuditEntry[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

function parseAuditEntry(raw: unknown): AuditEntry | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const occurredAt = dateTime(raw.occurredAt);
  if (!id || !occurredAt) return null;
  return {
    id,
    occurredAt,
    type: oneOf(raw.type, AUDIT_EVENT_TYPES),
    title: text(raw.title),
    description: text(raw.description),
    actorName: isObject(raw.actor) ? text(raw.actor.name) : null,
    facilityId: identifier(raw.facilityId),
    reference: text(raw.reference),
    result: text(raw.result),
  };
}

/**
 * GET /admin/audit-log — o pagină din jurnal. Cu `actorId` primești doar acțiunile
 * făcute de acel cont (în profil: rezervările și anulările persoanei); cu `date`,
 * `type` și `facilityId`, doar evenimentele zilei / tipului / facilității alese.
 */
export async function getAuditLog(
  params: {
    actorId?: string | null;
    date?: string | null;
    type?: AuditEventType | null;
    facilityId?: string | null;
    page: number;
    pageSize: number;
  },
  signal?: AbortSignal,
): Promise<AuditPage> {
  if (!Number.isInteger(params.page) || params.page < 1) throw new Error("Pagină invalidă.");
  if (!Number.isInteger(params.pageSize) || params.pageSize < 1 || params.pageSize > 100) throw new Error("Paginare invalidă.");
  const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
  if (params.actorId) {
    if (!identifier(params.actorId)) throw new Error("Identificator invalid.");
    query.set("actorId", params.actorId);
  }
  if (params.date) {
    requireDate(params.date);
    query.set("date", params.date);
  }
  if (params.type) {
    if (!AUDIT_EVENT_TYPES.includes(params.type)) throw new Error("Tip de eveniment invalid.");
    query.set("type", params.type);
  }
  if (params.facilityId) {
    if (!identifier(params.facilityId)) throw new Error("Facilitate invalidă.");
    query.set("facilityId", params.facilityId);
  }
  const raw = await apiRequest<unknown>(`/admin/audit-log?${query.toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru jurnalul de acțiuni.");
  return {
    items: list(raw.items)
      .map(parseAuditEntry)
      .filter((e): e is AuditEntry => e !== null),
    page: count(raw.page) || params.page,
    pageSize: count(raw.pageSize) || params.pageSize,
    totalItems: count(raw.totalItems),
    totalPages: Math.max(1, count(raw.totalPages)),
  };
}

/** GET /admin/audit-log/export — jurnalul unei zile, ca fișier CSV (contractul are doar `date`). */
export async function exportAuditLog(date: string) {
  requireDate(date);
  return apiDownload(`/admin/audit-log/export?${new URLSearchParams({ date, format: "csv" }).toString()}`);
}

// ===========================================================================
// Livrarea notificărilor — /admin/notification-deliveries (coada de reîncercare)
// ===========================================================================

// `Channel` și `CHANNELS` sunt cele de la incidente (mai sus în fișier).
export type DeliveryStatus = "queued" | "sent" | "delivered" | "retrying" | "failed";
const DELIVERY_STATUSES: readonly DeliveryStatus[] = ["queued", "sent", "delivered", "retrying", "failed"];

/** Starea unei livrări, pe înțeles. */
export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  queued: "În așteptare",
  sent: "Trimisă",
  delivered: "Livrată",
  retrying: "În reîncercare",
  failed: "Eșuată",
};

/** Livrările care încă nu au ajuns la destinatar (coada de reîncercare). */
export const PENDING_DELIVERY: readonly DeliveryStatus[] = ["queued", "retrying", "failed"];

/** O livrare (`NotificationDelivery` din contract), cu valorile verificate. */
export type NotificationDelivery = {
  id: string;
  notificationId: string | null;
  channel: Channel | null;
  status: DeliveryStatus;
  reference: string | null;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
  createdAt: string | null;
};

export type DeliveriesPage = {
  items: NotificationDelivery[];
  totalItems: number;
  /** Câte alerte așteaptă reîncercarea (`pendingRetryCount`). */
  pendingRetryCount: number;
};

function parseDelivery(raw: unknown): NotificationDelivery | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const status = oneOf(raw.status, DELIVERY_STATUSES);
  if (!id || !status) return null;
  return {
    id,
    notificationId: identifier(raw.notificationId),
    channel: oneOf(raw.channel, CHANNELS),
    status,
    reference: text(raw.reference),
    attempts: count(raw.attempts),
    lastError: text(raw.lastError),
    nextAttemptAt: dateTime(raw.nextAttemptAt),
    createdAt: dateTime(raw.createdAt),
  };
}

/** GET /admin/notification-deliveries — livrările (prima pagină, cele mai noi). */
export async function getNotificationDeliveries(signal?: AbortSignal): Promise<DeliveriesPage> {
  const raw = await apiRequest<unknown>("/admin/notification-deliveries?page=1&pageSize=100", "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru livrarea notificărilor.");
  return {
    items: list(raw.items)
      .map(parseDelivery)
      .filter((d): d is NotificationDelivery => d !== null),
    totalItems: count(raw.totalItems),
    pendingRetryCount: count(raw.pendingRetryCount),
  };
}

/** GET /admin/notification-deliveries/{id} — detaliile unei livrări. */
export async function getNotificationDelivery(id: string, signal?: AbortSignal): Promise<NotificationDelivery> {
  if (!identifier(id)) throw new Error("Identificator invalid.");
  const raw = await apiRequest<unknown>(`/admin/notification-deliveries/${encodeURIComponent(id)}`, "GET", undefined, {}, { signal });
  const delivery = parseDelivery(raw);
  if (!delivery) throw new Error("Răspuns invalid pentru livrare.");
  return delivery;
}

/** POST /admin/notification-deliveries/{id}/retry — „Reîncearcă acum”. */
export async function retryNotificationDelivery(id: string): Promise<NotificationDelivery> {
  if (!identifier(id)) throw new Error("Identificator invalid.");
  const raw = await apiRequest<unknown>(`/admin/notification-deliveries/${encodeURIComponent(id)}/retry`, "POST");
  const delivery = parseDelivery(raw);
  if (!delivery) throw new Error("Răspuns invalid pentru livrare.");
  return delivery;
}

// ===========================================================================
// Suspendarea / reactivarea accesului — PATCH /admin/users/{userId}/access
// ===========================================================================

/** Lungimea motivului (contractul cere maximum 300; minimul e același ca la anulări). */
export const ACCESS_REASON_MIN = 3;
export const ACCESS_REASON_MAX = 300;

/**
 * Suspendă (`suspended`) sau reactivează (`active`) accesul unui cont, cu motiv obligatoriu.
 * Nu schimbă identitatea din SSO sau cota; serverul scrie acțiunea în jurnal.
 * Întoarce noua stare a accesului, confirmată de server.
 */
export async function updateUserAccess(id: string, status: "active" | "suspended", reason: string): Promise<AccessStatus> {
  if (status !== "active" && status !== "suspended") throw new Error("Stare de acces invalidă.");
  const trimmed = reason.trim();
  if (trimmed.length < ACCESS_REASON_MIN || trimmed.length > ACCESS_REASON_MAX) {
    throw new Error(`Motivul trebuie să aibă între ${ACCESS_REASON_MIN} și ${ACCESS_REASON_MAX} de caractere.`);
  }
  const raw = await apiRequest<unknown>(`/admin/users/${idPath(id)}/access`, "PATCH", { status, reason: trimmed });
  // Răspunsul este `User`: trebuie să fie același cont. `accessStatus` e opțional în contract;
  // dacă lipsește, 200 („Acces actualizat”) confirmă starea cerută; dacă e altă stare, nu o afișăm.
  if (!isObject(raw) || identifier(raw.id) !== id) throw new Error("Răspuns invalid la schimbarea accesului. Reîncarcă profilul.");
  const confirmed = raw.accessStatus === undefined ? status : oneOf(raw.accessStatus, ACCESS_STATUSES);
  if (confirmed !== status) throw new Error("Serverul nu a confirmat schimbarea accesului. Reîncarcă profilul.");
  return confirmed;
}

// ===========================================================================
// Regulamentul platformei — GET /rules (public; pagina „Ajutor și regulament”)
// ===========================================================================

/** O regulă (`code` = numărul afișat, ex. „01”). */
export type PlatformRule = { code: string; title: string; description: string };

/** Valorile pe care se bazează regulile (toate opționale în contract). */
export type RuleParameters = {
  slotDurationMinutes: number | null;
  monthlyIncludedBookings: number | null;
  minCancellationNoticeHours: number | null;
  reminderLeadHours: number | null;
  timezone: string | null;
};

export type PlatformRules = { version: string | null; rules: PlatformRule[]; parameters: RuleParameters };

/** Cel mult atâtea reguli afișăm (protecție la un răspuns neașteptat de mare). */
const MAX_RULES = 50;

/** Un număr întreg pozitiv rezonabil sau null. */
function positiveInt(value: unknown, max: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= max ? value : null;
}

/** GET /rules — regulile verificate; cele fără titlu sau descriere sunt ignorate. */
export async function getRules(signal?: AbortSignal): Promise<PlatformRules> {
  const raw = await apiRequest<unknown>("/rules", "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru regulament.");
  const rules = list(raw.rules)
    .slice(0, MAX_RULES)
    .map((item): PlatformRule | null => {
      if (!isObject(item)) return null;
      const title = text(item.title);
      const description = text(item.description);
      if (!title || !description) return null;
      const code = text(item.code);
      return { code: code && code.length <= 8 ? code : "", title, description };
    })
    .filter((r): r is PlatformRule => r !== null);
  const p = isObject(raw.parameters) ? raw.parameters : {};
  const version = text(raw.version);
  return {
    version: version && version.length <= 32 ? version : null,
    rules,
    parameters: {
      slotDurationMinutes: positiveInt(p.slotDurationMinutes, 24 * 60),
      monthlyIncludedBookings: positiveInt(p.monthlyIncludedBookings, 1000),
      minCancellationNoticeHours: positiveInt(p.minCancellationNoticeHours, 24 * 30),
      reminderLeadHours: positiveInt(p.reminderLeadHours, 24 * 30),
      timezone: text(p.timezone),
    },
  };
}

// ===========================================================================
// Rapoarte de activitate — /admin/reports
// ===========================================================================

/** Rezervările unei facilități din perioada raportului. */
export type ReportFacilityRow = {
  facilityId: string;
  facilityName: string;
  upcoming: number;
  completed: number;
  cancelled: number;
  total: number;
  /** Încasat net la facilitate în perioadă (încasat − rambursat), în lei. */
  revenue: number;
};

/**
 * Încasările perioadei (`summary.revenue`): plățile încasate (după data plății) și
 * rambursările încheiate (după data rambursării), în lei.
 */
export type ReportRevenue = {
  collected: number;
  refunded: number;
  net: number;
  /** Câte plăți încasate au fost la preț redus, respectiv la preț întreg. */
  reducedPriceBookings: number;
  fullPriceBookings: number;
};

/** Raportul de activitate (`ReportSummary` din contract): doar numere agregate. */
export type ReportSummary = {
  from: string;
  to: string;
  totals: { registered: number; upcomingConfirmed: number; completed: number; cancelled: number };
  byFacility: ReportFacilityRow[];
  maintenance: { closures: number; bookingsCancelled: number; quotasRefunded: number; usersNotified: number };
  revenue: ReportRevenue;
  note: string | null;
};

/**
 * O sumă din raport: rambursările pot depăși încasările perioadei (o plată din luna
 * trecută rambursată acum), deci netul poate fi negativ. Altfel 0.
 */
function reportMoney(value: unknown): number {
  const amount = isObject(value) ? value.amount : null;
  return typeof amount === "number" && Number.isFinite(amount) && Math.abs(amount) <= 100_000_000 ? amount : 0;
}

/** Filtrele raportului: perioada (obligatorie) și, opțional, o facilitate. */
export type ReportQuery = { from: string; to: string; facilityId: string | null };

/** Un număr întreg ≥ 0 (altfel 0): contoarele nu pot fi negative sau fracționare. */
function reportCount(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10_000_000 ? value : 0;
}

/** Parametrii raportului, verificați înainte de a ajunge în adresă. */
function reportParams(params: ReportQuery): URLSearchParams {
  requireDate(params.from);
  requireDate(params.to);
  if (params.to < params.from) throw new Error("Interval de date invalid.");
  const query = new URLSearchParams({ from: params.from, to: params.to });
  if (params.facilityId) {
    if (!identifier(params.facilityId)) throw new Error("Facilitate invalidă.");
    query.set("facilityId", params.facilityId);
  }
  return query;
}

/** GET /admin/reports/summary — raportul pe perioadă (și facilitate). */
export async function getReportSummary(params: ReportQuery, signal?: AbortSignal): Promise<ReportSummary> {
  const raw = await apiRequest<unknown>(`/admin/reports/summary?${reportParams(params).toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru raport.");
  const totals = isObject(raw.totals) ? raw.totals : {};
  const maintenance = isObject(raw.maintenance) ? raw.maintenance : {};
  const byFacility = list(raw.byFacility).flatMap((item): ReportFacilityRow[] => {
    if (!isObject(item)) return [];
    const facilityId = identifier(item.facilityId);
    const facilityName = text(item.facilityName);
    if (!facilityId || !facilityName) return [];
    return [
      {
        facilityId,
        facilityName,
        upcoming: reportCount(item.upcoming),
        completed: reportCount(item.completed),
        cancelled: reportCount(item.cancelled),
        total: reportCount(item.total),
        revenue: reportMoney(item.revenue),
      },
    ];
  });
  const revenue = isObject(raw.revenue) ? raw.revenue : {};
  return {
    from: params.from,
    to: params.to,
    totals: {
      registered: reportCount(totals.registered),
      upcomingConfirmed: reportCount(totals.upcomingConfirmed),
      completed: reportCount(totals.completed),
      cancelled: reportCount(totals.cancelled),
    },
    byFacility,
    maintenance: {
      closures: reportCount(maintenance.closures),
      bookingsCancelled: reportCount(maintenance.bookingsCancelled),
      quotasRefunded: reportCount(maintenance.quotasRefunded),
      usersNotified: reportCount(maintenance.usersNotified),
    },
    revenue: {
      collected: reportMoney(revenue.collected),
      refunded: reportMoney(revenue.refunded),
      net: reportMoney(revenue.net),
      reducedPriceBookings: reportCount(revenue.reducedPriceBookings),
      fullPriceBookings: reportCount(revenue.fullPriceBookings),
    },
    note: text(raw.note),
  };
}

/** Formatele de export din contract (`format` la GET /admin/reports/export). */
export type ReportFormat = "csv" | "pdf" | "xlsx";

/** GET /admin/reports/export — fișierul raportului (aceleași filtre). */
export async function exportReport(params: ReportQuery & { format: ReportFormat }) {
  const query = reportParams(params);
  query.set("format", params.format);
  return apiDownload(`/admin/reports/export?${query.toString()}`);
}

// ===========================================================================
// Facilități — POST /admin/facilities, PUT / DELETE /admin/facilities/{facilityId}
// (KAN-82). Lista vine din catalogul public GET /facilities?includeUnavailable=true,
// care întoarce și facilitățile dezactivate (cu starea `closed`).
// ===========================================================================

export type SportCode = "football" | "fitness" | "swimming" | "basketball" | "volleyball" | "tennis";
export type AmenityCode =
  | "changing_rooms"
  | "showers"
  | "floodlights"
  | "accessibility"
  | "cardio"
  | "weights"
  | "swim_lanes"
  | "bleachers"
  | "sports_flooring";

/** Sporturile permise de backend (`SportCode`), cu etichetele din `facility_catalog.py`. */
export const SPORT_OPTIONS: readonly { code: SportCode; label: string }[] = [
  { code: "football", label: "Fotbal" },
  { code: "fitness", label: "Fitness" },
  { code: "swimming", label: "Înot" },
  { code: "basketball", label: "Baschet" },
  { code: "volleyball", label: "Volei" },
  { code: "tennis", label: "Tenis" },
];

/** Dotările permise de backend (`AmenityCode`), cu etichetele din `facility_catalog.py`. */
export const AMENITY_OPTIONS: readonly { code: AmenityCode; label: string }[] = [
  { code: "changing_rooms", label: "Vestiare" },
  { code: "showers", label: "Dușuri" },
  { code: "floodlights", label: "Nocturnă" },
  { code: "accessibility", label: "Accesibilitate" },
  { code: "cardio", label: "Aparate cardio" },
  { code: "weights", label: "Greutăți" },
  { code: "swim_lanes", label: "Culoare de înot" },
  { code: "bleachers", label: "Tribune" },
  { code: "sports_flooring", label: "Parchet sportiv" },
];

const SPORT_CODES = SPORT_OPTIONS.map((o) => o.code);
const AMENITY_CODES = AMENITY_OPTIONS.map((o) => o.code);

/** Limitele din `FacilityWrite` (backend: `app/schemas/admin_facility.py`). */
export const FACILITY_LIMITS = {
  nameMin: 2,
  nameMax: 100,
  descriptionMax: 500,
  campusMin: 2,
  campusMax: 150,
  imageUrlMax: 500,
  capacityMax: 50,
  priceMax: 10_000,
} as const;

/** Facilitatea, așa cum o vede pagina de administrare. */
export type AdminFacility = {
  id: string;
  name: string;
  description: string;
  campus: string;
  /** Doar adrese http(s) absolute; altfel `null` (ex. imaginea inclusă în aplicație, în modul mock). */
  imageUrl: string | null;
  sports: SportCode[];
  amenities: AmenityCode[];
  /** `closed` = dezactivată (backend: `is_active = false`). */
  status: FacilityStatus;
  statusNote: string | null;
  /** „HH:00”. */
  openingTime: string;
  closingTime: string;
  /** Rezervări simultane; `null` dacă serverul nu trimite câmpul. */
  capacity: number | null;
  /** Prețurile unui interval de 60 de minute (lei); `null` dacă serverul nu le trimite. */
  fullPrice: number | null;
  reducedPrice: number | null;
};

/** Corpul pentru creare / editare (`FacilityWrite` din contract, plus extensia `capacity`). */
export type FacilityInput = {
  name: string;
  description: string | null;
  campus: string | null;
  imageUrl: string | null;
  sports: SportCode[];
  amenities: AmenityCode[];
  openingTime: string;
  closingTime: string;
  capacity: number;
  fullPrice: number;
  reducedPrice: number;
};

/** Un text lung (descrierea), cu limita lui; `""` dacă lipsește. */
function longText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Adresa imaginii, dacă e o adresă web obișnuită (http / https). Altfel `null`. */
export function safeImageUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > FACILITY_LIMITS.imageUrlMax) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Un preț în lei (0–10 000), sau `null`. */
function price(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= FACILITY_LIMITS.priceMax ? value : null;
}

/** Codurile sporturilor / dotărilor: din `[{ code, label }]` (răspuns) păstrăm doar codurile cunoscute. */
function codes<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  const found = list(value).map((entry) => (isObject(entry) ? entry.code : entry));
  return [...new Set(found.filter((code): code is T => typeof code === "string" && (allowed as readonly string[]).includes(code)))];
}

export function parseAdminFacility(raw: unknown): AdminFacility | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const name = text(raw.name);
  const status = oneOf(raw.status, FACILITY_STATUSES);
  const opening = wholeHour(raw.openingTime);
  const closing = wholeHour(raw.closingTime);
  if (!id || !name || !status || opening === null || closing === null || closing <= opening) return null;
  const pricing = isObject(raw.pricing) ? raw.pricing : {};
  const capacity =
    typeof raw.capacity === "number" && Number.isInteger(raw.capacity) && raw.capacity >= 1 && raw.capacity <= FACILITY_LIMITS.capacityMax
      ? raw.capacity
      : null;
  return {
    id,
    name,
    description: longText(raw.description, FACILITY_LIMITS.descriptionMax),
    campus: text(raw.campus) ?? "",
    imageUrl: safeImageUrl(raw.imageUrl),
    sports: codes(raw.sports, SPORT_CODES),
    amenities: codes(raw.amenities, AMENITY_CODES),
    status,
    statusNote: text(raw.statusNote),
    openingTime: raw.openingTime as string,
    closingTime: raw.closingTime as string,
    capacity,
    fullPrice: price(pricing.fullPrice),
    reducedPrice: price(pricing.reducedPrice),
  };
}

/** Câte pagini de 100 citim cel mult din catalog (500 de facilități ajung din plin). */
const FACILITY_PAGES = 5;

/** GET /facilities?includeUnavailable=true — toate facilitățile, inclusiv cele dezactivate. */
export async function getAdminFacilities(signal?: AbortSignal): Promise<AdminFacility[]> {
  const result: AdminFacility[] = [];
  for (let page = 1; page <= FACILITY_PAGES; page += 1) {
    const query = new URLSearchParams({ includeUnavailable: "true", page: String(page), pageSize: "100" });
    const raw = await apiRequest<unknown>(`/facilities?${query.toString()}`, "GET", undefined, {}, { signal });
    if (!isObject(raw)) throw new Error("Răspuns invalid pentru lista facilităților.");
    for (const item of list(raw.items)) {
      const facility = parseAdminFacility(item);
      if (facility && !result.some((f) => f.id === facility.id)) result.push(facility);
    }
    if (page >= count(raw.totalPages)) break;
  }
  return result;
}

/**
 * Trimitem doar câmpurile din `FacilityWrite`: backend-ul refuză orice alt câmp (400).
 * Textele goale devin `null` (descrierea se golește, campusul revine la „Campus USV”).
 */
function facilityBody(input: FacilityInput) {
  return {
    name: input.name,
    description: input.description || null,
    campus: input.campus || null,
    imageUrl: input.imageUrl || null,
    sports: input.sports,
    amenities: input.amenities,
    openingTime: input.openingTime,
    closingTime: input.closingTime,
    capacity: input.capacity,
    fullPrice: input.fullPrice,
    reducedPrice: input.reducedPrice,
  };
}

/** POST /admin/facilities — adaugă facilitatea (201). Se trece în jurnal (`facility_created`). */
export async function createFacility(input: FacilityInput): Promise<AdminFacility> {
  const facility = parseAdminFacility(await apiRequest<unknown>("/admin/facilities", "POST", facilityBody(input)));
  if (!facility) throw new Error("Răspuns invalid la adăugarea facilității.");
  return facility;
}

/**
 * PUT /admin/facilities/{facilityId} — înlocuiește câmpurile facilității.
 * 409 dacă programul nou lasă în afară rezervări / activități sau dacă
 * capacitatea scade sub rezervările dintr-un interval.
 */
export async function updateFacility(id: string, input: FacilityInput): Promise<AdminFacility> {
  const facility = parseAdminFacility(await apiRequest<unknown>(`/admin/facilities/${idPath(id)}`, "PUT", facilityBody(input)));
  if (!facility) throw new Error("Răspuns invalid la salvarea facilității.");
  return facility;
}

/**
 * DELETE /admin/facilities/{facilityId} — dezactivează facilitatea (204). Rămâne în
 * istoric și în catalog (`closed`), dar nu mai poate fi rezervată. 409 dacă are
 * rezervări active neîncheiate sau dacă e deja dezactivată.
 */
export async function deactivateFacility(id: string): Promise<void> {
  await apiRequest<unknown>(`/admin/facilities/${idPath(id)}`, "DELETE");
}

// ===========================================================================
// Importul orarului universitar din CSV — POST /admin/activities/import/preview
// și POST /admin/activities/import (KAN-106). Corpul este fișierul, ca text/csv.
// ===========================================================================

/** Limitele serverului: fișierul are cel mult 512 KB și 500 de rânduri. */
export const IMPORT_MAX_BYTES = 512 * 1024;
export const IMPORT_MAX_ROWS = 500;

/** Coloanele din antet; ultimele trei sunt opționale. */
export const IMPORT_COLUMNS = [
  "nume",
  "tip",
  "facilitate",
  "organizator",
  "data",
  "ora_inceput",
  "ora_sfarsit",
  "repetare",
  "pana_la",
  "mesaj_calendar",
] as const;

/** `ok` = se importă; `conflict` = are rezervări suprapuse; `error` = nu se poate importa. */
export type ImportRowStatus = "ok" | "conflict" | "error";
const IMPORT_ROW_STATUSES: readonly ImportRowStatus[] = ["ok", "conflict", "error"];

export type ImportRow = {
  /** Numărul rândului în fișier (antetul este rândul 1). */
  row: number;
  status: ImportRowStatus;
  name: string | null;
  facilityName: string | null;
  /** Prima apariție. */
  startTime: string | null;
  endTime: string | null;
  /** Câte apariții are (1 sau săptămânal). */
  occurrences: number;
  affectedBookings: number;
  errors: string[];
};

export type ImportPreview = {
  totalRows: number;
  okRows: number;
  conflictRows: number;
  errorRows: number;
  /** `true` dacă nu există rânduri cu erori. */
  canImport: boolean;
  affectedBookings: number;
  paymentsToRefund: number;
  /** Suma care s-ar rambursa (lei). */
  refundTotal: number;
  rows: ImportRow[];
};

export type ImportResult = { created: number; cancelledBookings: number };

/** Erorile unui rând: texte scurte, cel mult 10. */
function messages(value: unknown): string[] {
  return list(value)
    .map(text)
    .filter((m): m is string => m !== null)
    .slice(0, 10);
}

function parseImportRow(raw: unknown): ImportRow | null {
  if (!isObject(raw)) return null;
  const row = count(raw.row);
  const status = oneOf(raw.status, IMPORT_ROW_STATUSES);
  if (!row || !status) return null;
  const startTime = dateTime(raw.startTime);
  const endTime = dateTime(raw.endTime);
  const interval = validInterval(startTime, endTime);
  return {
    row,
    status,
    name: text(raw.name),
    facilityName: text(raw.facilityName),
    startTime: interval ? startTime : null,
    endTime: interval ? endTime : null,
    occurrences: count(raw.occurrences),
    affectedBookings: count(raw.affectedBookings),
    errors: messages(raw.errors),
  };
}

/** O sumă `Money` ({ amount, currency: "RON" }) → numărul de lei (0 dacă lipsește). */
function moneyAmount(value: unknown): number {
  const amount = isObject(value) ? value.amount : null;
  return typeof amount === "number" && Number.isFinite(amount) && amount >= 0 ? amount : 0;
}

function parseImportPreview(raw: unknown): ImportPreview {
  if (!isObject(raw)) throw new Error("Răspuns invalid la verificarea fișierului.");
  const rows = list(raw.rows)
    .slice(0, IMPORT_MAX_ROWS)
    .map(parseImportRow)
    .filter((r): r is ImportRow => r !== null);
  const errorRows = count(raw.errorRows);
  return {
    totalRows: count(raw.totalRows),
    okRows: count(raw.okRows),
    conflictRows: count(raw.conflictRows),
    errorRows,
    // Importul e permis doar dacă serverul o spune și nu vedem niciun rând cu erori.
    canImport: raw.canImport === true && errorRows === 0 && rows.every((r) => r.status !== "error"),
    affectedBookings: count(raw.affectedBookings),
    paymentsToRefund: count(raw.paymentsToRefund),
    refundTotal: moneyAmount(raw.refundTotal),
    rows,
  };
}

/** Fișierul trebuie să fie un CSV de cel mult 512 KB (serverul verifică din nou). */
function checkImportFile(file: File) {
  if (file.size === 0) throw new Error("Fișierul este gol.");
  if (file.size > IMPORT_MAX_BYTES) throw new Error("Fișierul este prea mare (cel mult 512 KB).");
  if (!/\.csv$/i.test(file.name)) throw new Error("Alege un fișier .csv.");
}

/** POST /admin/activities/import/preview — verifică fiecare rând; nu modifică nimic. */
export async function previewActivityImport(file: File, signal?: AbortSignal): Promise<ImportPreview> {
  checkImportFile(file);
  return parseImportPreview(
    await apiUpload<unknown>("/admin/activities/import/preview", file, "text/csv", { signal }),
  );
}

/**
 * POST /admin/activities/import — creează toate activitățile (totul sau nimic).
 * Cu `resolveConflicts`, rezervările suprapuse se anulează, titularii sunt anunțați
 * și plățile rambursate; fără el, serverul răspunde 409 dacă există suprapuneri.
 */
export async function importActivities(file: File, resolveConflicts: boolean): Promise<ImportResult> {
  checkImportFile(file);
  const query = resolveConflicts ? "?resolveConflicts=true" : "";
  const raw = await apiUpload<unknown>(`/admin/activities/import${query}`, file, "text/csv");
  if (!isObject(raw)) throw new Error("Răspuns invalid la import.");
  return { created: count(raw.created), cancelledBookings: count(raw.cancelledBookings) };
}

// ===========================================================================
// Raportul lunar pe e-mail — GET /admin/reports/monthly și
// POST /admin/reports/monthly/send-now (KAN-113). În prima zi a fiecărei luni,
// fiecare administrator activ primește automat raportul lunii trecute (PDF).
// ===========================================================================

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Câte trimiteri afișăm cel mult (serverul întoarce ultimele 100). */
const MAX_MONTHLY_DELIVERIES = 100;

/** O trimitere programată a raportului unei luni către un administrator. */
export type MonthlyReportDelivery = {
  /** Luna raportului, „YYYY-MM”. */
  month: string;
  adminId: string;
  adminName: string;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
};

/** Rezultatul „Trimite-mi acum”. `delivered = false`: e-mailurile sunt simulate pe server. */
export type MonthlyReportSent = { month: string; sentTo: string; delivered: boolean };

function parseMonthlyDelivery(raw: unknown): MonthlyReportDelivery | null {
  if (!isObject(raw)) return null;
  const month = typeof raw.month === "string" && MONTH_PATTERN.test(raw.month) ? raw.month : null;
  const adminId = identifier(raw.adminId);
  const status = oneOf(raw.status, DELIVERY_STATUSES);
  if (!month || !adminId || !status) return null;
  return {
    month,
    adminId,
    adminName: text(raw.adminName) ?? "Administrator",
    status,
    attempts: count(raw.attempts),
    lastError: text(raw.lastError),
    sentAt: dateTime(raw.sentAt),
  };
}

/** GET /admin/reports/monthly — trimiterile programate, cele mai noi primele. */
export async function getMonthlyReportHistory(signal?: AbortSignal): Promise<MonthlyReportDelivery[]> {
  const raw = await apiRequest<unknown>("/admin/reports/monthly", "GET", undefined, {}, { signal });
  if (!Array.isArray(raw)) throw new Error("Răspuns invalid pentru istoricul rapoartelor lunare.");
  return raw
    .slice(0, MAX_MONTHLY_DELIVERIES)
    .map(parseMonthlyDelivery)
    .filter((d): d is MonthlyReportDelivery => d !== null);
}

/**
 * POST /admin/reports/monthly/send-now?month=YYYY-MM — trimite acum raportul lunii
 * doar administratorului curent (ex. pentru verificare). Trimiterile programate
 * nu se schimbă. 503 `EMAIL_NOT_SENT` dacă serverul de e-mail nu răspunde.
 */
export async function sendMonthlyReportNow(month: string): Promise<MonthlyReportSent> {
  if (!MONTH_PATTERN.test(month)) throw new Error("Lună invalidă.");
  const raw = await apiRequest<unknown>(`/admin/reports/monthly/send-now?month=${month}`, "POST");
  if (!isObject(raw)) throw new Error("Răspuns invalid la trimiterea raportului.");
  const sentTo = typeof raw.sentTo === "string" ? raw.sentTo.slice(0, 254) : "";
  return {
    month: typeof raw.month === "string" && MONTH_PATTERN.test(raw.month) ? raw.month : month,
    sentTo,
    delivered: raw.delivered === true,
  };
}

// ===========================================================================
// Gradul de ocupare — GET /admin/reports/occupancy (KAN-112). Unitatea este
// „ora-loc”: o oră din program pentru un loc (bazinul cu 4 culoare are 4 ore-loc
// în fiecare oră). Ocuparea = ore-loc rezervate / ore-loc disponibile (în %);
// orele blocate de activități USV sau mentenanță nu sunt disponibile.
// ===========================================================================

/** Cea mai lungă perioadă acceptată de server (zile). */
export const OCCUPANCY_MAX_DAYS = 92;

export type OccupancyTotals = {
  places: number;
  blocked: number;
  available: number;
  booked: number;
  free: number;
  /** Procente (0–100); `null` dacă nu există ore disponibile. */
  rate: number | null;
};

/** O celulă din harta „zi a săptămânii × oră” (1 = luni … 7 = duminică). */
export type OccupancyCell = OccupancyTotals & { weekday: number; label: string; hour: string };

export type FacilityOccupancy = {
  facilityId: string;
  name: string;
  capacity: number;
  openingTime: string;
  closingTime: string;
  totals: OccupancyTotals;
  byWeekday: (OccupancyTotals & { weekday: number; label: string })[];
  byHour: (OccupancyTotals & { hour: string })[];
  heatmap: OccupancyCell[];
  busiest: OccupancyCell[];
  quietest: OccupancyCell[];
};

export type OccupancyReport = {
  from: string;
  to: string;
  overall: OccupancyTotals;
  facilities: FacilityOccupancy[];
};

const WEEKDAY_LABELS = ["Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă", "Duminică"];
const HOUR_PATTERN = /^([01]\d|2[0-3]):00$/;
/** Câte celule acceptăm într-o hartă (7 zile × 24 de ore). */
const MAX_CELLS = 7 * 24;

function occupancyTotals(raw: unknown): OccupancyTotals {
  const o = isObject(raw) ? raw : {};
  const rate = typeof o.rate === "number" && Number.isFinite(o.rate) ? Math.min(100, Math.max(0, o.rate)) : null;
  return {
    places: count(o.places),
    blocked: count(o.blocked),
    available: count(o.available),
    booked: count(o.booked),
    free: count(o.free),
    rate,
  };
}

/** Ziua săptămânii (1–7) și eticheta ei; eticheta o alegem noi, după număr. */
function weekdayOf(raw: Json): { weekday: number; label: string } | null {
  const weekday = typeof raw.weekday === "number" && Number.isInteger(raw.weekday) ? raw.weekday : 0;
  return weekday >= 1 && weekday <= 7 ? { weekday, label: WEEKDAY_LABELS[weekday - 1] } : null;
}

function occupancyCell(raw: unknown): OccupancyCell | null {
  if (!isObject(raw)) return null;
  const day = weekdayOf(raw);
  const hour = typeof raw.hour === "string" && HOUR_PATTERN.test(raw.hour) ? raw.hour : null;
  return day && hour ? { ...occupancyTotals(raw), ...day, hour } : null;
}

function cells(value: unknown, max = MAX_CELLS): OccupancyCell[] {
  return list(value)
    .slice(0, max)
    .map(occupancyCell)
    .filter((c): c is OccupancyCell => c !== null);
}

function parseFacilityOccupancy(raw: unknown): FacilityOccupancy | null {
  if (!isObject(raw)) return null;
  const facilityId = identifier(raw.facilityId);
  const name = text(raw.name);
  const opening = wholeHour(raw.openingTime);
  const closing = wholeHour(raw.closingTime);
  if (!facilityId || !name || opening === null || closing === null) return null;
  return {
    facilityId,
    name,
    capacity: Math.max(1, count(raw.capacity)),
    openingTime: raw.openingTime as string,
    closingTime: raw.closingTime as string,
    totals: occupancyTotals(raw.totals),
    byWeekday: list(raw.byWeekday)
      .slice(0, 7)
      .flatMap((item) => {
        const day = isObject(item) ? weekdayOf(item) : null;
        return day ? [{ ...occupancyTotals(item), ...day }] : [];
      }),
    byHour: list(raw.byHour)
      .slice(0, 24)
      .flatMap((item) =>
        isObject(item) && typeof item.hour === "string" && HOUR_PATTERN.test(item.hour)
          ? [{ ...occupancyTotals(item), hour: item.hour }]
          : [],
      ),
    heatmap: cells(raw.heatmap),
    busiest: cells(raw.busiest, 10),
    quietest: cells(raw.quietest, 10),
  };
}

/**
 * GET /admin/reports/occupancy?from=&to=[&facilityId=] — ocuparea pe facilități,
 * zile ale săptămânii, ore și harta „zi × oră”. Cel mult 92 de zile.
 */
export async function getOccupancyReport(params: ReportQuery, signal?: AbortSignal): Promise<OccupancyReport> {
  const raw = await apiRequest<unknown>(`/admin/reports/occupancy?${reportParams(params).toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru gradul de ocupare.");
  return {
    from: isValidIsoDate(raw.dateFrom) ? raw.dateFrom : params.from,
    to: isValidIsoDate(raw.dateTo) ? raw.dateTo : params.to,
    overall: occupancyTotals(raw.overall),
    facilities: list(raw.facilities)
      .slice(0, MAX_ITEMS)
      .map(parseFacilityOccupancy)
      .filter((f): f is FacilityOccupancy => f !== null),
  };
}

// ===========================================================================
// Plățile — GET /admin/payments/{paymentId} și POST /admin/payments/{paymentId}/refund
// (fereastra „Plata” din Rezervări). Plățile conțin date personale: serverul le
// trimite cu `Cache-Control: no-store`, iar noi nu le păstrăm nicăieri.
// ===========================================================================

/** Cine a pornit o rambursare (aceleași valori ca la anulare). */
export type RefundStatus = "pending" | "succeeded" | "failed";
const REFUND_STATUSES: readonly RefundStatus[] = ["pending", "succeeded", "failed"];

export type Refund = {
  id: string;
  amount: number;
  initiatedBy: CancelledBy | null;
  reason: string | null;
  status: RefundStatus;
  createdAt: string | null;
  completedAt: string | null;
};

/** Plata văzută de administrator, cu rambursările și istoricul din jurnal. */
export type PaymentDetails = {
  id: string;
  bookingId: string | null;
  bookingCode: string | null;
  facilityName: string | null;
  startTime: string | null;
  endTime: string | null;
  userName: string | null;
  userRole: string | null;
  priceTier: PriceTier | null;
  amount: number;
  status: PaymentStatus;
  /** Doar marca și ultimele 4 cifre ale cardului (numărul complet nu ajunge la server). */
  card: { brand: string | null; last4: string | null } | null;
  failureMessage: string | null;
  attempts: number;
  expiresAt: string | null;
  paidAt: string | null;
  refundedAmount: number | null;
  refunds: Refund[];
  receiptNumber: string | null;
  createdAt: string | null;
  history: AuditEntry[];
};

function parseRefund(raw: unknown): Refund | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const amount = moneyOrNull(raw.amount);
  const status = oneOf(raw.status, REFUND_STATUSES);
  if (!id || amount === null || !status) return null;
  return {
    id,
    amount,
    initiatedBy: oneOf(raw.initiatedBy, CANCELLED_BY),
    reason: text(raw.reason),
    status,
    createdAt: dateTime(raw.createdAt),
    completedAt: dateTime(raw.completedAt),
  };
}

function parsePaymentDetails(raw: unknown): PaymentDetails | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const status = oneOf(raw.status, PAYMENT_STATUSES);
  const amount = moneyOrNull(raw.amount);
  if (!id || !status || amount === null) return null;
  const facility = isObject(raw.facility) ? raw.facility : {};
  const slot = isObject(raw.slot) ? raw.slot : {};
  const user = isObject(raw.user) ? raw.user : {};
  const card = isObject(raw.card) ? raw.card : null;
  const startTime = dateTime(slot.startTime);
  const endTime = dateTime(slot.endTime);
  const interval = validInterval(startTime, endTime);
  return {
    id,
    bookingId: identifier(raw.bookingId),
    bookingCode: text(raw.bookingCode),
    facilityName: text(facility.name),
    startTime: interval ? startTime : null,
    endTime: interval ? endTime : null,
    userName: text(user.name),
    userRole: text(user.role),
    priceTier: oneOf(raw.priceTier, PRICE_TIERS),
    amount,
    status,
    card: card
      ? {
          brand: text(card.brand),
          // Doar 4 cifre; orice altceva este ignorat.
          last4: typeof card.last4 === "string" && /^\d{4}$/.test(card.last4) ? card.last4 : null,
        }
      : null,
    failureMessage: text(raw.failureMessage),
    attempts: count(raw.attempts),
    expiresAt: dateTime(raw.expiresAt),
    paidAt: dateTime(raw.paidAt),
    refundedAmount: moneyOrNull(raw.refundedAmount),
    refunds: list(raw.refunds)
      .slice(0, 20)
      .map(parseRefund)
      .filter((r): r is Refund => r !== null),
    receiptNumber: text(raw.receiptNumber),
    createdAt: dateTime(raw.createdAt),
    history: list(raw.history)
      .slice(0, 50)
      .map(parseAuditEntry)
      .filter((e): e is AuditEntry => e !== null),
  };
}

/** GET /admin/payments/{paymentId} — plata cu titularul, rezervarea, rambursările și istoricul. */
export async function getAdminPayment(id: string, signal?: AbortSignal): Promise<PaymentDetails> {
  const payment = parsePaymentDetails(
    await apiRequest<unknown>(`/admin/payments/${idPath(id)}`, "GET", undefined, {}, { signal }),
  );
  if (!payment) throw new Error("Răspuns invalid pentru plată.");
  return payment;
}

// ---------------------------------------------------------------------------
// Lista plăților — GET /admin/payments și GET /admin/payments/export
// ---------------------------------------------------------------------------

/** Filtrele listei de plăți; `from` / `to` = ziua creării plății. */
export type PaymentsQuery = {
  q?: string;
  status?: PaymentStatus | null;
  facilityId?: string | null;
  from?: string | null;
  to?: string | null;
  page: number;
  pageSize: number;
};

/** Încasat, rambursat și net pentru filtrele aplicate (toate paginile), în lei. */
export type PaymentTotals = { collected: number; refunded: number; net: number };

/** O pagină din lista plăților, cu totalurile de bani pentru filtre. */
export type PaymentsPage = {
  items: PaymentDetails[];
  totals: PaymentTotals;
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

/** O sumă din totaluri (≥ 0; altfel 0). */
function totalMoney(value: unknown): number {
  const amount = isObject(value) ? value.amount : null;
  return typeof amount === "number" && Number.isFinite(amount) && amount >= 0 && amount <= 100_000_000 ? amount : 0;
}

/** Parametrii listei / exportului, verificați înainte de a ajunge în adresă. */
function paymentParams(params: Omit<PaymentsQuery, "page" | "pageSize">): URLSearchParams {
  const query = filterParams(params);
  if (params.from && params.to && params.to < params.from) throw new Error("Interval de date invalid.");
  if (params.status) {
    if (!PAYMENT_STATUSES.includes(params.status)) throw new Error("Stare invalidă.");
    query.set("status", params.status);
  }
  return query;
}

/**
 * GET /admin/payments — plățile campusului, cele mai noi primele, cu căutare după nume,
 * cod de rezervare (USV-…) sau număr de chitanță (CH-…).
 */
export async function getAdminPaymentsPage(params: PaymentsQuery, signal?: AbortSignal): Promise<PaymentsPage> {
  if (!Number.isInteger(params.page) || params.page < 1) throw new Error("Pagină invalidă.");
  const query = paymentParams(params);
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));
  const raw = await apiRequest<unknown>(`/admin/payments?${query.toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru plăți.");
  const totals = isObject(raw.totals) ? raw.totals : {};
  return {
    items: list(raw.items)
      .map(parsePaymentDetails)
      .filter((p): p is PaymentDetails => p !== null),
    totals: { collected: totalMoney(totals.collected), refunded: totalMoney(totals.refunded), net: reportMoney(totals.net) },
    page: count(raw.page) || params.page,
    pageSize: count(raw.pageSize) || params.pageSize,
    totalItems: count(raw.totalItems),
    totalPages: Math.max(1, count(raw.totalPages)),
  };
}

/** Formatele exportului de plăți (`format` la GET /admin/payments/export). */
export type PaymentExportFormat = "csv" | "xlsx" | "pdf";

/**
 * GET /admin/payments/export — plățile create în perioadă (`from` și `to` obligatorii,
 * cel mult un an), cu starea și facilitatea alese. Conține date personale.
 */
export async function exportPayments(
  params: { from: string; to: string; status?: PaymentStatus | null; facilityId?: string | null },
  format: PaymentExportFormat,
) {
  requireDate(params.from);
  requireDate(params.to);
  const query = paymentParams({ from: params.from, to: params.to, status: params.status, facilityId: params.facilityId });
  query.set("format", format);
  return apiDownload(`/admin/payments/export?${query.toString()}`);
}

/** Limitele motivului rambursării (3–300 de caractere, ca la anulare). */
export const REFUND_REASON_MIN = 3;
export const REFUND_REASON_MAX = 300;

/**
 * POST /admin/payments/{paymentId}/refund — rambursare integrală a unei plăți încasate,
 * fără anularea rezervării. Motivul e obligatoriu și ajunge în jurnal; titularul e anunțat.
 * 409 `PAYMENT_NOT_REFUNDABLE` dacă plata nu e încasată sau a fost deja rambursată.
 */
export async function refundAdminPayment(id: string, reason: string): Promise<void> {
  const trimmed = reason.trim();
  if (trimmed.length < REFUND_REASON_MIN || trimmed.length > REFUND_REASON_MAX) {
    throw new Error(`Motivul trebuie să aibă între ${REFUND_REASON_MIN} și ${REFUND_REASON_MAX} de caractere.`);
  }
  await apiRequest<unknown>(`/admin/payments/${idPath(id)}/refund`, "POST", { reason: trimmed });
}

// ===========================================================================
// Sesizările utilizatorilor — GET /admin/facility-reports[/{id}] și
// PATCH /admin/facility-reports/{id} (KAN-109). Fotografia: GET /facility-reports/{id}/photo
// (cu autentificare, deci se descarcă și se afișează local, nu printr-o adresă directă).
// ===========================================================================

/** Starea unei sesizări: nouă → în lucru → rezolvată (cu redeschidere). */
export type ReportStatus = "new" | "in_progress" | "resolved";
export const REPORT_STATUSES: readonly ReportStatus[] = ["new", "in_progress", "resolved"];

/** Schimbările de stare permise de server (aceleași ca în backend). */
export const REPORT_TRANSITIONS: Record<ReportStatus, readonly ReportStatus[]> = {
  new: ["in_progress", "resolved"],
  in_progress: ["resolved"],
  resolved: ["in_progress"],
};

/** Lungimea maximă a răspunsului pentru autor. */
export const REPORT_NOTE_MAX = 500;
/** Tipurile de imagine acceptate de server pentru fotografie. */
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** Cea mai mare fotografie acceptată (serverul primește cel mult 2 MB). */
const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

export type FacilityReport = {
  id: string;
  /** Codul afișat, ex. „SES-12”. */
  code: string;
  facilityId: string | null;
  facilityName: string;
  bookingId: string | null;
  description: string;
  status: ReportStatus;
  hasPhoto: boolean;
  /** Răspunsul administratorului, văzut de autor. */
  adminNote: string | null;
  createdAt: string;
  updatedAt: string | null;
  resolvedAt: string | null;
  reporter: { id: string; name: string; email: string | null; role: string | null } | null;
};

export type FacilityReportsPage = {
  items: FacilityReport[];
  /** Câte sesizări are fiecare stare (pentru file). */
  totals: Record<ReportStatus, number>;
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

/** Un text lung (descrierea sau răspunsul), fără să-l tăiem la 200 de caractere. */
function longReportText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

/** O adresă de e-mail simplă (doar pentru afișare); altfel `null`. */
function email(value: unknown): string | null {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(value) ? value : null;
}

function parseFacilityReport(raw: unknown): FacilityReport | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const code = text(raw.code);
  const status = oneOf(raw.status, REPORT_STATUSES);
  const createdAt = dateTime(raw.createdAt);
  const description = longReportText(raw.description, 1000);
  if (!id || !code || !status || !createdAt || !description) return null;
  const reporter = isObject(raw.reporter) ? raw.reporter : null;
  const reporterId = reporter ? identifier(reporter.id) : null;
  return {
    id,
    code,
    facilityId: identifier(raw.facilityId),
    facilityName: text(raw.facilityName) ?? "Facilitate",
    bookingId: identifier(raw.bookingId),
    description,
    status,
    hasPhoto: raw.hasPhoto === true,
    adminNote: longReportText(raw.adminNote, REPORT_NOTE_MAX),
    createdAt,
    updatedAt: dateTime(raw.updatedAt),
    resolvedAt: dateTime(raw.resolvedAt),
    reporter:
      reporter && reporterId
        ? { id: reporterId, name: text(reporter.name) ?? "Utilizator", email: email(reporter.email), role: text(reporter.role) }
        : null,
  };
}

/** GET /admin/facility-reports — sesizările, cele mai noi primele, cu totalurile pe stări. */
export async function getFacilityReports(
  params: { status: ReportStatus | null; facilityId: string | null; page: number; pageSize: number },
  signal?: AbortSignal,
): Promise<FacilityReportsPage> {
  if (!Number.isInteger(params.page) || params.page < 1) throw new Error("Pagină invalidă.");
  if (!Number.isInteger(params.pageSize) || params.pageSize < 1 || params.pageSize > 100) throw new Error("Paginare invalidă.");
  const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
  if (params.status) {
    if (!REPORT_STATUSES.includes(params.status)) throw new Error("Stare invalidă.");
    query.set("status", params.status);
  }
  if (params.facilityId) {
    if (!identifier(params.facilityId)) throw new Error("Facilitate invalidă.");
    query.set("facilityId", params.facilityId);
  }
  const raw = await apiRequest<unknown>(`/admin/facility-reports?${query.toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru sesizări.");
  const totals = isObject(raw.totals) ? raw.totals : {};
  return {
    items: list(raw.items)
      .map(parseFacilityReport)
      .filter((r): r is FacilityReport => r !== null),
    totals: { new: count(totals.new), in_progress: count(totals.in_progress), resolved: count(totals.resolved) },
    page: count(raw.page) || params.page,
    pageSize: count(raw.pageSize) || params.pageSize,
    totalItems: count(raw.totalItems),
    totalPages: Math.max(1, count(raw.totalPages)),
  };
}

/** GET /admin/facility-reports/{id} — o sesizare (pentru reîmprospătare după o schimbare). */
export async function getFacilityReport(id: string, signal?: AbortSignal): Promise<FacilityReport> {
  const report = parseFacilityReport(
    await apiRequest<unknown>(`/admin/facility-reports/${idPath(id)}`, "GET", undefined, {}, { signal }),
  );
  if (!report) throw new Error("Răspuns invalid pentru sesizare.");
  return report;
}

/**
 * PATCH /admin/facility-reports/{id} — schimbă starea și / sau răspunsul pentru autor.
 * La o stare nouă, autorul primește o notificare în aplicație și pe e-mail.
 * 409 `INVALID_STATUS_TRANSITION` / `REPORT_STATUS_UNCHANGED`.
 */
export async function updateFacilityReport(
  id: string,
  change: { status?: ReportStatus; adminNote?: string },
): Promise<FacilityReport> {
  const body: { status?: ReportStatus; adminNote?: string } = {};
  if (change.status) {
    if (!REPORT_STATUSES.includes(change.status)) throw new Error("Stare invalidă.");
    body.status = change.status;
  }
  if (change.adminNote !== undefined) {
    const note = change.adminNote.trim();
    if (note.length > REPORT_NOTE_MAX) throw new Error(`Răspunsul are cel mult ${REPORT_NOTE_MAX} de caractere.`);
    body.adminNote = note;
  }
  if (!body.status && body.adminNote === undefined) throw new Error("Nu există nicio modificare.");
  const report = parseFacilityReport(await apiRequest<unknown>(`/admin/facility-reports/${idPath(id)}`, "PATCH", body));
  if (!report) throw new Error("Răspuns invalid la actualizarea sesizării.");
  return report;
}

/**
 * GET /facility-reports/{id}/photo — fotografia, ca fișier local (Blob). Acceptăm doar
 * JPEG, PNG sau WebP de cel mult 2 MB; orice alt răspuns este refuzat.
 */
export async function getFacilityReportPhoto(id: string, signal?: AbortSignal): Promise<Blob> {
  const file = await apiDownload(`/facility-reports/${idPath(id)}/photo`, { signal });
  const type = file.blob.type.split(";")[0].trim().toLowerCase();
  if (!PHOTO_TYPES.includes(type) || file.blob.size === 0 || file.blob.size > PHOTO_MAX_BYTES) {
    throw new Error("Fotografia nu are un format acceptat.");
  }
  return file.blob;
}

// ===========================================================================
// Preferințele contului de administrator — GET / PUT /admin/me/preferences (KAN-83).
// Se deschid din meniul contului (săgeata din dreapta sus), nu din meniul lateral.
// Rămâne doar `inAppNotifications`: administratorii primesc notificări doar în
// aplicație (clopoțelul); opțiunile pe e-mail au fost scoase și din backend.
// ===========================================================================

export type AdminPreferences = {
  /** Notificările din clopoțel (sesizări noi, alerte care nu au putut fi livrate). */
  inAppNotifications: boolean;
};

/** Valoarea implicită a serverului, până la prima salvare. */
export const DEFAULT_ADMIN_PREFERENCES: AdminPreferences = { inAppNotifications: true };

function parsePreferences(raw: unknown): AdminPreferences {
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru preferințe.");
  // Doar `true` / `false`; orice altă valoare înseamnă valoarea implicită.
  return {
    inAppNotifications:
      typeof raw.inAppNotifications === "boolean" ? raw.inAppNotifications : DEFAULT_ADMIN_PREFERENCES.inAppNotifications,
  };
}

/** GET /admin/me/preferences — preferințele salvate (sau cele implicite). */
export async function getAdminPreferences(signal?: AbortSignal): Promise<AdminPreferences> {
  return parsePreferences(await apiRequest<unknown>("/admin/me/preferences", "GET", undefined, {}, { signal }));
}

/**
 * PUT /admin/me/preferences — doar `true` / `false` (serverul refuză câmpurile
 * necunoscute). Schimbarea apare în jurnal (`preferences_updated`).
 */
export async function saveAdminPreferences(preferences: AdminPreferences): Promise<AdminPreferences> {
  const body: AdminPreferences = { inAppNotifications: preferences.inAppNotifications === true };
  return parsePreferences(await apiRequest<unknown>("/admin/me/preferences", "PUT", body));
}

// ===========================================================================
// Clopoțelul administratorului — notificările din aplicație (aceleași rute ca la
// utilizatori: /notifications). Administratorii primesc doar două categorii:
// sesizare nouă și alertă nelivrată, fiecare cu un buton spre pagina potrivită.
// ===========================================================================

export type AdminNotification = {
  id: string;
  category: string | null;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
  /** Butonul din card: pagina din administrare (`/admin/...`), dacă există. */
  action: { label: string; href: string } | null;
};

export type AdminNotificationsPage = { items: AdminNotification[]; unreadCount: number };

/** Câte notificări arată clopoțelul (cele mai noi). */
export const BELL_PAGE_SIZE = 10;

/**
 * Doar legături către paginile zonei de administrare (ex. „/admin/sesizari?stare=noi”):
 * fără alt domeniu, fără „//”, „..” sau caractere neobișnuite. Altfel nu afișăm butonul.
 */
function adminHref(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 200) return null;
  return /^\/admin\/[a-z0-9-]+(\/[a-z0-9-]+)*(\?[a-z0-9=&-]*)?$/i.test(value) && !value.includes("..") ? value : null;
}

function parseAdminNotification(raw: unknown): AdminNotification | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const title = text(raw.title);
  const createdAt = dateTime(raw.createdAt);
  if (!id || !title || !createdAt) return null;
  const action = isObject(raw.action) && raw.action.type === "open_admin_page" ? raw.action : null;
  const href = action ? adminHref(action.href) : null;
  return {
    id,
    category: text(raw.category),
    title,
    body: typeof raw.body === "string" ? raw.body.trim().slice(0, 500) : "",
    read: raw.read === true,
    createdAt,
    action: action && href ? { label: text(action.label) ?? "Deschide", href } : null,
  };
}

/** GET /notifications — cele mai noi notificări, cu numărul total de necitite. */
export async function getAdminNotifications(signal?: AbortSignal): Promise<AdminNotificationsPage> {
  const query = new URLSearchParams({ page: "1", pageSize: String(BELL_PAGE_SIZE) });
  const raw = await apiRequest<unknown>(`/notifications?${query.toString()}`, "GET", undefined, {}, { signal });
  if (!isObject(raw)) throw new Error("Răspuns invalid pentru notificări.");
  return {
    items: list(raw.items)
      .slice(0, BELL_PAGE_SIZE)
      .map(parseAdminNotification)
      .filter((n): n is AdminNotification => n !== null),
    unreadCount: count(raw.unreadCount),
  };
}

/** GET /notifications/unread-count — numărul de pe clopoțel. */
export async function getUnreadNotificationsCount(signal?: AbortSignal): Promise<number> {
  const raw = await apiRequest<unknown>("/notifications/unread-count", "GET", undefined, {}, { signal });
  return isObject(raw) ? count(raw.unreadCount) : 0;
}

/** PATCH /notifications/{id} — marchează o notificare ca citită. */
export async function markNotificationRead(id: string): Promise<void> {
  await apiRequest<unknown>(`/notifications/${idPath(id)}`, "PATCH", { read: true });
}

/** POST /notifications/read-all — marchează toate notificările ca citite. */
export async function markAllNotificationsRead(): Promise<void> {
  await apiRequest<unknown>("/notifications/read-all", "POST");
}
