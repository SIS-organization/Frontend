// Mock pentru rutele /admin/* din contract:
//   GET  /admin/schedule, GET /admin/bookings, GET /admin/bookings/{bookingId}
//   POST /admin/bookings/{bookingId}/cancel (rambursează integral plata încasată)
//   GET /admin/payments, GET /admin/payments/export (CSV), GET /admin/payments/{paymentId},
//   POST /admin/payments/{paymentId}/refund
//   GET / PUT /admin/me/preferences (preferințele contului de administrator)
//   GET /notifications[/unread-count], PATCH /notifications/{id}, POST /notifications/read-all (clopoțelul)
//   GET /admin/facility-reports[/{id}], PATCH /admin/facility-reports/{id}, GET /facility-reports/{id}/photo
//   GET  /admin/waitlist, GET /admin/bookings/export (CSV)
//   GET  /admin/users, GET /admin/users/export (CSV)
//   GET  /admin/users/{userId}, GET /admin/users/{userId}/bookings
//   PATCH /admin/users/{userId}/access (suspendă / reactivează; se trece în jurnal)
//   GET  /admin/audit-log (construit din rezervări: confirmări, anulări, cote restituite)
//   POST /admin/activities/preview, POST /admin/activities
//   GET / PUT / DELETE /admin/activities/{activityId}
//   POST /admin/activities/import/preview, POST /admin/activities/import (orar CSV)
//   GET /admin/incidents, POST /admin/incidents/preview, POST /admin/incidents
//   GET /admin/incidents/{id}, GET /admin/incidents/{id}/log, POST /admin/incidents/{id}/reopen
//   GET /admin/reports/summary, GET /admin/reports/export (CSV)
//   GET /admin/reports/occupancy (gradul de ocupare pe facilități, zile și ore)
//   GET /admin/reports/monthly, POST /admin/reports/monthly/send-now (raportul lunar pe e-mail)
//   GET /admin/audit-log/export (CSV), GET /admin/notification-deliveries[/{id}], POST .../{id}/retry
//   POST /admin/facilities, PUT / DELETE /admin/facilities/{facilityId} (lista: GET /facilities, în apiMock)
// Se comportă ca backend-ul: fără token → 401, alt rol decât administrator → 403,
// date invalide → 400 / 422, suprapuneri → 409. Răspunsurile au forma din Swagger.
//
// Ține minte ce se schimbă (activități, blocări, rezervări anulate) cât timp
// pagina e deschisă, ca fluxurile să poată fi testate cap-coadă fără backend.
// La reîncărcarea paginii, totul revine la datele inițiale.

import { ApiError, type HttpMethod } from "../api/client";
import { mockRoleForToken } from "./authMock";
import type { AmenityCode, SportCode } from "../api/facilities";
import { facilityResponse } from "./apiMock";
import {
  AMENITY_LABELS,
  DEFAULT_CAMPUS,
  SPORT_LABELS,
  addFacility,
  allFacilities,
  deactivateFacility,
  facilityIds,
  replaceFacility,
  storedFacility,
  type StoredFacility,
} from "./facilityStore";

/** Numele canalelor, ca în interfață (descrierea intrării „Notificare retrimisă”). */
const MOCK_CHANNEL_LABEL: Record<string, string> = { email: "E-mail", in_app: "În aplicație" };


const TIMEZONE = "Europe/Bucharest";
const TEREN = facilityIds[1];
const FITNESS = facilityIds[2];
const BAZIN = facilityIds[3];
const SALA = facilityIds[4];

function fail(status: number, code: string, detail: string): never {
  throw new ApiError(detail, status, code);
}

function validDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function today() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(new Date());
}

/** „2026-10-20T18:00:00+03:00” — ora României, cu fusul orar al zilei respective. */
function at(date: string, hour: number) {
  const noon = new Date(`${date}T12:00:00Z`);
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, timeZoneName: "longOffset" })
    .formatToParts(noon)
    .find((part) => part.type === "timeZoneName")
    ?.value.replace("GMT", "") || "+00:00";
  return `${date}T${String(hour).padStart(2, "0")}:00:00${offset}`;
}

/** Numele curent al facilității (se schimbă dacă administratorul o redenumește). */
const facilityName = (id: string) => storedFacility(id)?.name ?? "Facilitate";

/** O facilitate cunoscută (inclusiv cele adăugate din „Administrare · Facilități”). */
const knownFacility = (id: unknown): id is string => typeof id === "string" && storedFacility(id) !== undefined;

type MockEntry = {
  facilityId: string;
  from: number;
  to: number;
  title: string;
  source: string;
  blockType: "course" | "event" | "maintenance" | "repair";
  incidentId?: string;
  activityId?: string;
};

/** Blocările inițiale ale unei zile (șablon fix, diferit doar sâmbăta și duminica). */
function templateFor(date: string): MockEntry[] {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = duminică
  if (weekday === 0) return [];
  if (weekday === 6) {
    return [{ facilityId: TEREN, from: 10, to: 12, title: "Turneu interfacultăți", source: "Eveniment USV", blockType: "event" }];
  }
  return [
    { facilityId: SALA, from: 8, to: 10, title: "Educație fizică · anul I", source: "Curs universitar · FEFS", blockType: "course" },
    { facilityId: FITNESS, from: 10, to: 13, title: "Pregătire fizică · FEFS", source: "Curs universitar · FEFS", blockType: "course" },
    { facilityId: TEREN, from: 12, to: 14, title: "Selecție echipă universitară", source: "Eveniment USV", blockType: "event" },
    { facilityId: FITNESS, from: 13, to: 14, title: "Igienizare programată", source: "Întreținere", blockType: "maintenance" },
    { facilityId: TEREN, from: 14, to: 16, title: "Reparație instalație nocturnă", source: "Echipa tehnică", blockType: "repair" },
  ];
}

// ---------------------------------------------------------------------------
// „Baza de date” a mock-ului: se completează la prima cerere pentru o zi.
// ---------------------------------------------------------------------------

type MockActivity = {
  id: string;
  code: string;
  name: string;
  type: "course" | "event";
  facilityId: string;
  organizer: string;
  /** Prima apariție (ora României). */
  date: string;
  from: number;
  to: number;
  recurrence: { frequency: "none" | "weekly"; until: string | null };
  calendarMessage: string;
  status: "published" | "cancelled";
  createdAt: string;
};

type IncidentType = "urgent_cleaning" | "scheduled_cleaning" | "repair" | "equipment_failure" | "maintenance";
const INCIDENT_TYPES: IncidentType[] = ["urgent_cleaning", "scheduled_cleaning", "repair", "equipment_failure", "maintenance"];
/** Titlul blocării în orar, după tipul incidentului. */
const INCIDENT_TITLE: Record<IncidentType, string> = {
  urgent_cleaning: "Igienizare urgentă",
  scheduled_cleaning: "Igienizare programată",
  repair: "Reparație",
  equipment_failure: "Defecțiune echipament",
  maintenance: "Mentenanță",
};
// Canalele de notificare: doar în aplicație și pe e-mail.
const CHANNELS = ["in_app", "email"];

type MockIncident = {
  id: string;
  code: string;
  facilityId: string;
  type: IncidentType;
  title: string;
  publicReason: string;
  internalNote: string;
  /** Începutul și sfârșitul planificat (ISO, ora României). */
  start: string;
  end: string;
  status: "active" | "reopened_early" | "closed";
  reopenedAt: string | null;
  affectedBookings: number;
  quotasRefunded: number;
  notifiedUsers: number;
  channels: string[];
  createdAt: string;
  /** Jurnalul incidentului (AuditLogEntry; `type` = AuditEventType din contract). */
  log: { id: string; occurredAt: string; type: string; title: string; description: string }[];
};

const activities = new Map<string, MockActivity>();
const incidents = new Map<string, MockIncident>();
const bookings = new Map<string, MockBooking>();

/** O înscriere pe lista de așteptare (WaitlistEntry din contract). */
type MockWaitlistEntry = {
  id: string;
  facilityId: string;
  user: { id: string; name: string };
  startTime: string;
  endTime: string;
  position: number;
  status: "active" | "offered" | "fulfilled" | "declined" | "expired" | "cancelled";
  /** Mutare: rezervarea care ar fi înlocuită dacă oferta e acceptată. */
  replaceBookingId: string | null;
  offerExpiresAt: string | null;
  createdAt: string;
};
const waitlist = new Map<string, MockWaitlistEntry>();
const seededDays = new Set<string>();
let activityCounter = 120;
let incidentCounter = 300;

/** Prima dată când se cere o zi, îi creăm rezervările și activitățile din șablon. */
function ensureDay(date: string) {
  if (seededDays.has(date)) return;
  seededDays.add(date);
  for (const booking of seedBookings(date)) bookings.set(booking.id, booking);
  for (const entry of seedWaitlist(date)) waitlist.set(entry.id, entry);
  templateFor(date)
    .filter((e) => e.blockType === "maintenance" || e.blockType === "repair")
    .forEach((e, index) => {
      const id = `inc-${date.replaceAll("-", "")}-${index + 1}`;
      const end = at(date, e.to);
      // Blocarea a fost creată în ziua dinainte la 16:00, dar niciodată „în viitor”
      // (altfel, în jurnal, acțiunile de azi ar apărea înaintea creării ei).
      const createdAt = new Date(Math.min(Date.parse(at(addDays(date, -1), 16)), Date.now() - 3_600_000)).toISOString();
      const repair = e.blockType === "repair";
      incidents.set(id, {
        id,
        code: `INC-${date.slice(5, 7)}${date.slice(8, 10)}${index + 1}`,
        facilityId: e.facilityId,
        type: repair ? "repair" : "scheduled_cleaning",
        title: e.title,
        publicReason: repair
          ? "Reparație și verificare de siguranță. Blocare aplicată de echipa tehnică."
          : "Igienizarea programată a sălii și a echipamentelor.",
        internalNote: "",
        start: at(date, e.from),
        end,
        // Blocările din trecut sunt deja închise; restul sunt active.
        status: Date.parse(end) <= Date.now() ? "closed" : "active",
        reopenedAt: null,
        affectedBookings: repair ? 2 : 0,
        quotasRefunded: repair ? 2 : 0,
        notifiedUsers: repair ? 2 : 0,
        channels: ["in_app", "email"],
        createdAt,
        log: [
          {
            id: `${id}-log-1`,
            occurredAt: createdAt,
            type: "maintenance_closure",
            title: repair ? "Blocare aplicată de echipa tehnică" : "Igienizare programată",
            description: `${facilityName(e.facilityId)} · ${String(e.from).padStart(2, "0")}:00–${String(e.to).padStart(2, "0")}:00`,
          },
          ...(repair
            ? [{
                id: `${id}-log-2`,
                occurredAt: createdAt,
                type: "notification_sent",
                title: "2 persoane notificate",
                description: "Alerte trimise în aplicație și pe e-mail; cotele au fost restituite.",
              }]
            : []),
        ],
      });
    });
  templateFor(date)
    .filter((e) => e.blockType === "course" || e.blockType === "event")
    .forEach((e, index) => {
      const id = `act-${date.replaceAll("-", "")}-${index + 1}`;
      activities.set(id, {
        id,
        code: `ACT-${date.slice(5, 7)}${date.slice(8, 10)}${index + 1}`,
        name: e.title,
        type: e.blockType as "course" | "event",
        facilityId: e.facilityId,
        organizer: e.blockType === "course" ? "FEFS · Catedra de educație fizică" : "Clubul Sportiv Universitar",
        date,
        from: e.from,
        to: e.to,
        recurrence: { frequency: "none", until: null },
        calendarMessage: e.blockType === "course" ? "Sală rezervată pentru curs universitar." : "Facilitate rezervată pentru eveniment USV.",
        status: "published",
        createdAt: at(date, 7),
      });
    });
}

function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Zilele în care apare o activitate (o dată sau săptămânal, până la `until`). */
function occurrences(a: Pick<MockActivity, "date" | "recurrence">): string[] {
  if (a.recurrence.frequency !== "weekly" || !a.recurrence.until) return [a.date];
  const days: string[] = [];
  for (let d = a.date; d <= a.recurrence.until; d = addDays(d, 7)) days.push(d);
  return days;
}

/** Activitățile publicate care au loc într-o zi. */
function activitiesOn(date: string) {
  ensureDay(date);
  return [...activities.values()].filter((a) => a.status === "published" && occurrences(a).includes(date));
}

/** Sfârșitul efectiv al unui incident: ora deblocării anticipate, dacă a existat. */
const effectiveEnd = (i: MockIncident) => i.reopenedAt ?? i.end;

/**
 * Incidentele care blochează ceva într-o zi, tăiate la programul zilei (08–21).
 * Un incident de mai multe zile apare în fiecare zi pe care o acoperă.
 */
function incidentEntriesOn(date: string): MockEntry[] {
  ensureDay(date);
  const dayStart = Date.parse(at(date, 8));
  const dayEnd = Date.parse(at(date, 21));
  return [...incidents.values()]
    .filter((i) => i.status !== "closed" || Date.parse(effectiveEnd(i)) > Date.parse(i.start))
    .filter((i) => Date.parse(i.start) < dayEnd && Date.parse(effectiveEnd(i)) > dayStart)
    .map((i) => {
      const from = Date.parse(i.start) <= dayStart ? 8 : (localSlot(i.start)?.hour ?? 8);
      const to = Date.parse(effectiveEnd(i)) >= dayEnd ? 21 : (localSlot(effectiveEnd(i))?.hour ?? 21);
      return {
        facilityId: i.facilityId,
        from,
        to,
        title: i.title,
        source: `Incident ${i.code}`,
        blockType: i.type === "repair" || i.type === "equipment_failure" ? ("repair" as const) : ("maintenance" as const),
        incidentId: i.id,
      };
    })
    .filter((e) => e.to > e.from);
}

/** Toate blocările unei zile: incidentele (mentenanță, reparații) + activitățile publicate. */
function entriesFor(date: string): MockEntry[] {
  const fixed = incidentEntriesOn(date);
  const published = activitiesOn(date).map((a) => ({
    facilityId: a.facilityId,
    from: a.from,
    to: a.to,
    title: a.name,
    source: a.type === "course" ? `Curs universitar · ${a.organizer}` : `Eveniment USV · ${a.organizer}`,
    blockType: a.type,
    activityId: a.id,
  }));
  return [...fixed, ...published].sort((x, y) => x.from - y.from);
}

function bookingsOn(date: string) {
  ensureDay(date);
  return [...bookings.values()].filter((b) => b.startTime.startsWith(date));
}

function activityJson(a: MockActivity) {
  return {
    id: a.id,
    code: a.code,
    name: a.name,
    type: a.type,
    facilityId: a.facilityId,
    organizer: a.organizer,
    startTime: at(a.date, a.from),
    endTime: at(a.date, a.to),
    recurrence: a.recurrence,
    calendarMessage: a.calendarMessage,
    status: a.status,
    createdBy: "4",
    createdAt: a.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Validarea unei activități (ActivityCreate) și calculul suprapunerilor
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Data și ora (în România) ale unui moment ISO; null dacă nu e o oră fixă. */
function localSlot(iso: unknown): { date: string; hour: number } | null {
  if (typeof iso !== "string") return null;
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(time));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  if (get("minute") !== "00") return null;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

function textField(body: Json, key: string, min: number, max: number, label: string) {
  const value = body[key];
  if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) {
    fail(400, "VALIDATION_ERROR", `${label}: între ${min} și ${max} caractere.`);
  }
  return value.trim();
}

/**
 * Verifică un corp ActivityCreate. `existing` = activitatea editată (PUT): dacă
 * a început deja, ziua, ora de început și facilitatea ei pot rămâne în trecut,
 * dar nu pot fi schimbate.
 */
function parseActivityBody(raw: unknown, existing?: MockActivity) {
  if (!isObject(raw)) fail(400, "VALIDATION_ERROR", "Corpul cererii lipsește.");
  const name = textField(raw, "name", 3, 150, "Denumirea");
  const organizer = textField(raw, "organizer", 1, 150, "Organizatorul");
  const calendarMessage = raw.calendarMessage === undefined ? "" : textField(raw, "calendarMessage", 0, 200, "Mesajul");
  if (raw.type !== "course" && raw.type !== "event") fail(400, "VALIDATION_ERROR", "Tip de activitate necunoscut.");
  const facilityId = raw.facilityId;
  if (!knownFacility(facilityId)) {
    fail(400, "VALIDATION_ERROR", "Facilitate necunoscută.");
  }
  const start = localSlot(raw.startTime);
  const end = localSlot(raw.endTime);
  if (!start || !end || start.date !== end.date || end.hour <= start.hour || start.hour < 8 || end.hour > 21) {
    fail(422, "INVALID_TIME_RANGE", "Intervalul trebuie să fie în aceeași zi, la ore fixe, între 08:00 și 21:00.");
  }
  const alreadyStarted = existing !== undefined && Date.parse(at(existing.date, existing.from)) <= Date.now();
  if (alreadyStarted) {
    // Activitate în desfășurare: se pot schimba detaliile și ora de sfârșit, nu și începutul.
    const sameStart = start.date === existing.date && start.hour === existing.from && facilityId === existing.facilityId;
    const sameRecurrence = JSON.stringify(isObject(raw.recurrence) ? { frequency: raw.recurrence.frequency ?? "none", until: raw.recurrence.until ?? null } : { frequency: "none", until: null }) === JSON.stringify(existing.recurrence);
    if (!sameStart || !sameRecurrence) {
      fail(422, "ACTIVITY_ALREADY_STARTED", "Activitatea a început deja: facilitatea, ziua, ora de început și repetarea nu se mai pot schimba.");
    }
  } else if (Date.parse(String(raw.startTime)) <= Date.now()) {
    fail(422, "INVALID_TIME_RANGE", "Intervalul a început deja. Alege o oră viitoare.");
  }
  if (Date.parse(String(raw.endTime)) <= Date.now()) {
    fail(422, "INVALID_TIME_RANGE", "Ora de sfârșit a trecut deja.");
  }
  const rec = isObject(raw.recurrence) ? raw.recurrence : {};
  const frequency = rec.frequency === "weekly" ? "weekly" : "none";
  const until = frequency === "weekly" ? rec.until : null;
  if (frequency === "weekly" && (!validDate(typeof until === "string" ? until : null) || (until as string) < start.date)) {
    fail(422, "INVALID_RECURRENCE", "Pentru repetare alege data ultimei apariții (după prima zi).");
  }
  if (frequency === "weekly" && (until as string) > addDays(start.date, 7 * 26)) {
    fail(422, "INVALID_RECURRENCE", "Repetarea poate dura cel mult 26 de săptămâni.");
  }
  return {
    name,
    organizer,
    calendarMessage,
    type: raw.type as "course" | "event",
    facilityId: facilityId as string,
    date: start.date,
    from: start.hour,
    to: end.hour,
    recurrence: { frequency: frequency as "none" | "weekly", until: (until as string | null) ?? null },
    resolveConflicts: raw.resolveConflicts === true,
  };
}

const ACTIVE_BOOKING = ["confirmed", "pending_payment", "in_verification", "awaiting_transfer"];
const overlaps = (aFrom: number, aTo: number, bFrom: number, bTo: number) => aFrom < bTo && bFrom < aTo;
const hourOf = (iso: string) => localSlot(iso)?.hour ?? -1;

/** Ce s-ar suprapune cu activitatea, în fiecare zi în care apare. */
function conflictsFor(input: ReturnType<typeof parseActivityBody>, ignoreId?: string) {
  const affected: MockBooking[] = [];
  const overlapping: MockActivity[] = [];
  let maintenance: MockEntry | null = null;
  for (const date of occurrences(input)) {
    for (const b of bookingsOn(date)) {
      if (b.facility.id === input.facilityId && ACTIVE_BOOKING.includes(b.status) &&
          overlaps(input.from, input.to, hourOf(b.startTime), hourOf(b.endTime))) affected.push(b);
    }
    for (const a of activitiesOn(date)) {
      if (a.id !== ignoreId && a.facilityId === input.facilityId && overlaps(input.from, input.to, a.from, a.to) &&
          !overlapping.includes(a)) overlapping.push(a);
    }
    maintenance ??= incidentEntriesOn(date).find(
      (e) => e.facilityId === input.facilityId && overlaps(input.from, input.to, e.from, e.to),
    ) ?? null;
  }
  return { affected, overlapping, maintenance };
}

function previewActivity(raw: unknown) {
  const input = parseActivityBody(raw);
  const { affected, overlapping, maintenance } = conflictsFor(input);
  const available = affected.length === 0 && overlapping.length === 0 && !maintenance;
  const message = maintenance
    ? `Intervalul se suprapune cu „${maintenance.title}”.`
    : overlapping.length > 0
      ? `Intervalul se suprapune cu ${overlapping.length === 1 ? "o altă activitate USV" : `${overlapping.length} activități USV`}.`
      : affected.length > 0
        ? `${affected.length} ${affected.length === 1 ? "rezervare afectată" : "rezervări afectate"}`
        : "Interval disponibil · 0 rezervări afectate";
  return { available, affectedBookings: affected, overlappingActivities: overlapping.map(activityJson), message };
}

function createActivity(raw: unknown) {
  const input = parseActivityBody(raw);
  // Reverificăm totul la salvare: între previzualizare și publicare se pot schimba lucruri.
  const { affected, overlapping, maintenance } = conflictsFor(input);
  if (overlapping.length > 0 || maintenance) {
    fail(409, "ACTIVITY_OVERLAPS_ACTIVITY", "Intervalul se suprapune cu o altă activitate sau cu o blocare de mentenanță.");
  }
  if (affected.length > 0 && !input.resolveConflicts) {
    fail(409, "ACTIVITY_CONFLICTS_WITH_BOOKINGS", `Intervalul are ${affected.length} rezervări suprapuse. Revizuiește-le înainte de publicare.`);
  }
  const now = new Date().toISOString();
  for (const b of affected) {
    // Rezervarea se anulează, iar studentul își primește înapoi rezervarea din cotă.
    b.status = "cancelled";
    b.cancelledBy = "university_activity";
    b.cancelReason = `Interval rezervat pentru „${input.name}”.`;
    b.cancelledAt = now;
    b.quotaRefunded = b.usesIncludedQuota;
    settlePayment(b, "university_activity", b.cancelReason, now);
  }
  activityCounter += 1;
  const activity: MockActivity = {
    id: `act-new-${activityCounter}`,
    code: `ACT-${activityCounter}`,
    name: input.name,
    type: input.type,
    facilityId: input.facilityId,
    organizer: input.organizer,
    date: input.date,
    from: input.from,
    to: input.to,
    recurrence: input.recurrence,
    calendarMessage: input.calendarMessage,
    status: "published",
    createdAt: now,
  };
  activities.set(activity.id, activity);
  return activityJson(activity);
}

/** Găsește activitatea; pentru cele din șablon, ziua se află din id (act-AAAALLZZ-n). */
function findActivity(id: string): MockActivity {
  const fromTemplate = /^act-(\d{4})(\d{2})(\d{2})-\d+$/.exec(id);
  if (fromTemplate) {
    const date = `${fromTemplate[1]}-${fromTemplate[2]}-${fromTemplate[3]}`;
    if (validDate(date)) ensureDay(date);
  }
  const activity = activities.get(id);
  if (!activity) fail(404, "NOT_FOUND", "Activitatea nu există.");
  return activity;
}

/** PUT: aceleași reguli ca la creare, dar activitatea nu se suprapune „cu ea însăși”. */
function updateActivity(id: string, raw: unknown) {
  const activity = findActivity(id);
  if (activity.status === "cancelled") fail(409, "ACTIVITY_CANCELLED", "Activitatea a fost anulată și nu mai poate fi editată.");
  const input = parseActivityBody(raw, activity);
  const { affected, overlapping, maintenance } = conflictsFor(input, id);
  if (overlapping.length > 0 || maintenance) {
    fail(409, "ACTIVITY_OVERLAPS_ACTIVITY", "Noul interval se suprapune cu o altă activitate sau cu o blocare de mentenanță.");
  }
  if (affected.length > 0 && !input.resolveConflicts) {
    fail(409, "ACTIVITY_CONFLICTS_WITH_BOOKINGS", `Noul interval are ${affected.length} rezervări suprapuse. Revizuiește-le înainte de salvare.`);
  }
  const now = new Date().toISOString();
  for (const b of affected) {
    b.status = "cancelled";
    b.cancelledBy = "university_activity";
    b.cancelReason = `Interval rezervat pentru „${input.name}”.`;
    b.cancelledAt = now;
    b.quotaRefunded = b.usesIncludedQuota;
    settlePayment(b, "university_activity", b.cancelReason, now);
  }
  Object.assign(activity, {
    name: input.name,
    type: input.type,
    facilityId: input.facilityId,
    organizer: input.organizer,
    date: input.date,
    from: input.from,
    to: input.to,
    recurrence: input.recurrence,
    calendarMessage: input.calendarMessage,
  });
  return activityJson(activity);
}

/** DELETE: anulează activitatea (în mock, toată), dacă mai are intervale viitoare. */
function cancelActivity(id: string, scope: string | null) {
  if (scope !== null && !["this_occurrence", "this_and_following", "series"].includes(scope)) {
    fail(400, "VALIDATION_ERROR", "Parametrul scope este invalid.");
  }
  const activity = findActivity(id);
  if (activity.status === "cancelled") fail(409, "ACTIVITY_CANCELLED", "Activitatea este deja anulată.");
  const days = occurrences(activity);
  if (Date.parse(at(days[days.length - 1], activity.to)) <= Date.now()) {
    fail(409, "ACTIVITY_ALREADY_ENDED", "Activitatea s-a încheiat deja; nu mai are intervale de eliberat.");
  }
  activity.status = "cancelled";
  return undefined; // 204 No Content
}

// ---------------------------------------------------------------------------
// Incidente / blocări de mentenanță
// ---------------------------------------------------------------------------

/** Forma `Incident` din contract. */
function incidentJson(i: MockIncident) {
  return {
    id: i.id,
    code: i.code,
    facility: { id: i.facilityId, name: facilityName(i.facilityId) },
    type: i.type,
    status: i.status,
    publicReason: i.publicReason,
    startTime: i.start,
    endTime: i.end,
    reopenedAt: i.reopenedAt,
    affectedBookings: i.affectedBookings,
    quotasRefunded: i.quotasRefunded,
    notifiedUsers: i.notifiedUsers,
    pendingNotifications: 0,
    createdBy: { id: "4", name: "Administratorul Bazei Sportive" },
    createdAt: i.createdAt,
  };
}

/** O blocare durează cel mult o săptămână; pentru mai mult se creează blocări noi. */
const MAX_BLOCK_HOURS = 7 * 24;

/** Verifică un corp IncidentCreate (aceleași reguli pentru previzualizare și creare). */
function parseIncidentBody(raw: unknown) {
  if (!isObject(raw)) fail(400, "VALIDATION_ERROR", "Corpul cererii lipsește.");
  const facilityId = raw.facilityId;
  if (!knownFacility(facilityId)) {
    fail(400, "VALIDATION_ERROR", "Facilitate necunoscută.");
  }
  if (!INCIDENT_TYPES.includes(raw.type as IncidentType)) fail(400, "VALIDATION_ERROR", "Tip de blocare necunoscut.");
  const publicReason = textField(raw, "publicReason", 5, 300, "Motivul vizibil");
  const internalNote = raw.internalNote === undefined ? "" : textField(raw, "internalNote", 0, 500, "Nota internă");
  const start = localSlot(raw.startTime);
  const end = localSlot(raw.endTime);
  if (!start || !end) fail(422, "INVALID_TIME_RANGE", "Începutul și sfârșitul trebuie să fie la ore fixe.");
  const startMs = Date.parse(String(raw.startTime));
  const endMs = Date.parse(String(raw.endTime));
  if (endMs <= startMs) fail(422, "INVALID_TIME_RANGE", "Sfârșitul trebuie să fie după început.");
  if (endMs <= Date.now()) fail(422, "INVALID_TIME_RANGE", "Intervalul s-a încheiat deja.");
  if (startMs < Date.now() - 3_600_000) fail(422, "INVALID_TIME_RANGE", "Începutul nu poate fi în trecut.");
  if ((endMs - startMs) / 3_600_000 > MAX_BLOCK_HOURS) fail(422, "INVALID_TIME_RANGE", "O blocare durează cel mult 7 zile.");
  const channels = Array.isArray(raw.notifyChannels) ? raw.notifyChannels : ["in_app", "email"];
  if (channels.some((c) => typeof c !== "string" || !CHANNELS.includes(c))) fail(400, "VALIDATION_ERROR", "Canal de notificare necunoscut.");
  return {
    facilityId: facilityId as string,
    type: raw.type as IncidentType,
    publicReason,
    internalNote,
    start: at(start.date, start.hour),
    end: at(end.date, end.hour),
    startMs,
    endMs,
    channels: [...new Set(channels as string[])],
    confirmed: raw.confirmed === true,
  };
}

/** Zilele (YYYY-MM-DD) dintre două momente, ca să încărcăm rezervările lor. */
function daysBetween(startIso: string, endIso: string) {
  const first = localSlot(startIso)!.date;
  const last = localSlot(endIso)!.date;
  const days: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Ce ar afecta blocarea: rezervările viitoare suprapuse și o eventuală altă blocare. */
function incidentImpact(input: ReturnType<typeof parseIncidentBody>) {
  const affected: MockBooking[] = [];
  for (const date of daysBetween(input.start, input.end)) {
    for (const b of bookingsOn(date)) {
      if (b.facility.id === input.facilityId && ACTIVE_BOOKING.includes(b.status) &&
          Date.parse(b.startTime) < input.endMs && Date.parse(b.endTime) > input.startMs &&
          Date.parse(b.endTime) > Date.now()) affected.push(b);
    }
  }
  const overlapping = [...incidents.values()].find(
    (i) => i.facilityId === input.facilityId && i.status === "active" &&
      Date.parse(i.start) < input.endMs && Date.parse(effectiveEnd(i)) > input.startMs,
  );
  if (overlapping) {
    fail(409, "INCIDENT_OVERLAP", `Facilitatea este deja blocată în acest interval (${overlapping.code}). Modifică intervalul.`);
  }
  return affected.sort((a, b) => a.startTime.localeCompare(b.startTime));
}

function previewIncident(raw: unknown) {
  const input = parseIncidentBody(raw);
  const affected = incidentImpact(input);
  return {
    facilityId: input.facilityId,
    startTime: input.start,
    endTime: input.end,
    durationHours: (input.endMs - input.startMs) / 3_600_000,
    affectedBookings: affected.map((b) => ({
      bookingId: b.id,
      code: b.code,
      userName: b.user.name,
      userRole: b.user.role,
      startTime: b.startTime,
      endTime: b.endTime,
      quotaWillBeRefunded: b.usesIncludedQuota,
    })),
    affectedCount: affected.length,
    quotaRefunds: affected.filter((b) => b.usesIncludedQuota).length,
    // În mock: o persoană pe lista de așteptare pentru fiecare zi cu rezervări afectate.
    waitlistInformed: new Set(affected.map((b) => b.startTime.slice(0, 10))).size,
    channels: input.channels,
    impactToken: affected.map((b) => b.id).join(","),
  };
}

function createIncident(raw: unknown) {
  const input = parseIncidentBody(raw);
  if (!input.confirmed) fail(422, "CONFIRMATION_REQUIRED", "Blocarea trebuie confirmată explicit (confirmed: true).");
  // Reverificăm impactul la salvare: între timp pot apărea rezervări noi.
  const affected = incidentImpact(input);
  const now = new Date().toISOString();
  for (const b of affected) {
    b.status = "cancelled";
    b.cancelledBy = "maintenance";
    b.cancelReason = input.publicReason;
    b.cancelledAt = now;
    b.quotaRefunded = b.usesIncludedQuota;
    settlePayment(b, "maintenance", b.cancelReason, now);
  }
  incidentCounter += 1;
  const id = `inc-new-${incidentCounter}`;
  const refunds = affected.filter((b) => b.usesIncludedQuota).length;
  const people = new Set(affected.map((b) => b.user.id)).size;
  const incident: MockIncident = {
    id,
    code: `INC-${incidentCounter}`,
    facilityId: input.facilityId,
    type: input.type,
    title: INCIDENT_TITLE[input.type],
    publicReason: input.publicReason,
    internalNote: input.internalNote,
    start: input.start,
    end: input.end,
    status: "active",
    reopenedAt: null,
    affectedBookings: affected.length,
    quotasRefunded: refunds,
    notifiedUsers: people,
    channels: input.channels,
    createdAt: now,
    log: [
      { id: `${id}-log-1`, occurredAt: now, type: "maintenance_closure", title: "Blocare aplicată", description: `${facilityName(input.facilityId)} · ${input.publicReason}` },
      { id: `${id}-log-2`, occurredAt: now, type: "booking_cancelled", title: `${affected.length} rezervări anulate`, description: `${refunds} cote restituite.` },
      { id: `${id}-log-3`, occurredAt: now, type: "notification_sent", title: `${people} persoane notificate`, description: `Canale: ${input.channels.join(", ") || "—"}.` },
    ],
  };
  incidents.set(id, incident);
  return incidentJson(incident);
}

/** Găsește incidentul; pentru cele din șablon, ziua se află din id (inc-AAAALLZZ-n). */
function findIncident(id: string): MockIncident {
  const fromTemplate = /^inc-(\d{4})(\d{2})(\d{2})-\d+$/.exec(id);
  if (fromTemplate) {
    const date = `${fromTemplate[1]}-${fromTemplate[2]}-${fromTemplate[3]}`;
    if (validDate(date)) ensureDay(date);
  }
  const incident = incidents.get(id);
  if (!incident) fail(404, "NOT_FOUND", "Incidentul nu există.");
  return incident;
}

/** GET /admin/incidents/{id}/log: jurnalul în forma AuditLogEntry, în ordine cronologică. */
function incidentLog(incident: MockIncident) {
  return [...incident.log]
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
    .map((entry) => ({
      ...entry,
      actor: { id: "4", name: "Administratorul Bazei Sportive", role: "administrator" },
      facilityId: incident.facilityId,
      reference: incident.code,
      result: entry.title,
    }));
}

/**
 * POST /admin/incidents/{id}/reopen — deblocare anticipată.
 * Cere `safetyConfirmed: true`; ora de redeschidere trebuie să fie fixă, în
 * intervalul blocării și nu în trecut. Rezervările anulate NU se reactivează.
 */
function reopenIncident(id: string, raw: unknown) {
  const incident = findIncident(id);
  if (!isObject(raw)) fail(400, "VALIDATION_ERROR", "Corpul cererii lipsește.");
  if (raw.safetyConfirmed !== true) {
    fail(422, "SAFETY_CONFIRMATION_REQUIRED", "Deblocarea cere confirmarea siguranței de către echipa tehnică.");
  }
  if (incident.status !== "active") fail(409, "INCIDENT_NOT_ACTIVE", "Incidentul nu mai este activ.");
  const slot = localSlot(raw.reopenFrom);
  if (!slot) fail(422, "INVALID_TIME_RANGE", "Ora de redeschidere trebuie să fie o oră fixă.");
  const reopenMs = Date.parse(String(raw.reopenFrom));
  if (reopenMs < Date.parse(incident.start) || reopenMs >= Date.parse(incident.end)) {
    fail(422, "INVALID_TIME_RANGE", "Ora de redeschidere trebuie să fie în intervalul blocării.");
  }
  const currentHourStart = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  if (reopenMs < currentHourStart) fail(422, "INVALID_TIME_RANGE", "Ora de redeschidere a trecut deja.");

  const reopenedAt = at(slot.date, slot.hour);
  incident.status = "reopened_early";
  incident.reopenedAt = reopenedAt;
  const endSlot = localSlot(incident.end)!;
  incident.log.push({
    id: `${incident.id}-log-${incident.log.length + 1}`,
    occurredAt: new Date().toISOString(),
    type: "facility_reopened",
    title: "Deblocare anticipată",
    description: `${facilityName(incident.facilityId)} redevine disponibilă de la ${String(slot.hour).padStart(2, "0")}:00 (blocarea era până la ${String(endSlot.hour).padStart(2, "0")}:00). Siguranța a fost confirmată de echipa tehnică.`,
  });
  return incidentJson(incident);
}

/** GET /admin/incidents: filtrare după stare, facilitate și zile, cu paginare. */
function listIncidents(query: URLSearchParams) {
  const status = query.get("status");
  if (status && !["active", "reopened_early", "closed"].includes(status)) fail(400, "VALIDATION_ERROR", "Stare necunoscută.");
  const from = query.get("from") ?? today();
  const to = query.get("to") ?? from;
  if (!validDate(from) || !validDate(to) || to < from) fail(400, "VALIDATION_ERROR", "Interval de date invalid.");
  const page = Number(query.get("page") ?? 1);
  const pageSize = Number(query.get("pageSize") ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    fail(400, "VALIDATION_ERROR", "Paginare invalidă.");
  }
  for (let d = from; d <= to; d = addDays(d, 1)) ensureDay(d);
  const facilityId = query.get("facilityId");
  const rangeStart = Date.parse(at(from, 0));
  const rangeEnd = Date.parse(at(addDays(to, 1), 0));
  const items = [...incidents.values()]
    .filter((i) => (!status || i.status === status) && (!facilityId || i.facilityId === facilityId))
    .filter((i) => Date.parse(i.start) < rangeEnd && Date.parse(effectiveEnd(i)) > rangeStart)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map(incidentJson);
  const startIndex = (page - 1) * pageSize;
  return { page, pageSize, totalItems: items.length, totalPages: Math.ceil(items.length / pageSize), items: items.slice(startIndex, startIndex + pageSize) };
}

function scheduleFor(date: string, facilityId: string | null) {
  const entries = entriesFor(date);
  const dayLabel =
    date === today() ? "Astăzi" : new Date(`${date}T12:00:00Z`).toLocaleDateString("ro-RO", { day: "numeric", month: "short" });
  const range = (e: MockEntry) => `${String(e.from).padStart(2, "0")}:00–${String(e.to).padStart(2, "0")}:00`;

  const facilitiesStatus = allFacilities().map((f) => {
    const id = f.id;
    // O facilitate dezactivată din „Facilități” apare închisă (ca `closed` în backend).
    if (!f.active) {
      return { facilityId: id, name: f.name, status: "closed", statusLabel: "Dezactivată", note: "Nu mai primește rezervări" };
    }
    const own = entries.filter((e) => e.facilityId === id);
    const block = own.find((e) => e.blockType === "repair" || e.blockType === "maintenance");
    const course = own.find((e) => e.blockType === "course" || e.blockType === "event");
    if (block) {
      return {
        facilityId: id,
        name: f.name,
        status: "under_maintenance",
        statusLabel: block.blockType === "repair" ? "Reparație activă" : "Mentenanță programată",
        note: `${dayLabel} · ${range(block)}`,
      };
    }
    if (id === SALA && course) {
      return { facilityId: id, name: f.name, status: "university_activity", statusLabel: "Activități USV", note: `Curs · ${range(course)}` };
    }
    return {
      facilityId: id,
      name: f.name,
      status: "operational",
      statusLabel: id === BAZIN ? "Operațional" : "Operațională",
      note: course ? `Curs USV · ${range(course)}` : id === BAZIN ? `${f.capacity} culoare · ${f.capacity} rezervări / oră` : "Fără blocări",
    };
  });

  // Incidentul afișat în orar: primul activ din zi (cel în desfășurare are prioritate).
  const dayIncidents = entries
    .filter((e) => e.incidentId)
    .map((e) => incidents.get(e.incidentId!)!)
    .filter((i) => i.status === "active")
    .sort((a, b) => Number(Date.parse(b.start) <= Date.now()) - Number(Date.parse(a.start) <= Date.now()) || Date.parse(a.start) - Date.parse(b.start));
  return {
    date,
    facilities: facilitiesStatus,
    entries: entries
      .filter((e) => !facilityId || e.facilityId === facilityId)
      .map((e) => ({
        startTime: at(date, e.from),
        endTime: at(date, e.to),
        title: e.title,
        facilityId: e.facilityId,
        facilityName: facilityName(e.facilityId),
        source: e.source,
        blockType: e.blockType,
        activityId: e.activityId ?? null,
        incidentId: e.incidentId ?? null,
      })),
    activeIncident: dayIncidents[0] ? incidentJson(dayIncidents[0]) : null,
  };
}

/**
 * Persoanele care rezervă în mock. Id-ul fiecăreia este `u-<poziția + 1>`, la fel ca în directorul
 * de utilizatori (USERS). Cristina Pop (u-10) nu are rezervări: contul ei nu e confirmat.
 */
const PEOPLE = [
  "Andrei Munteanu",
  "Daria Stan",
  "Radu Ionescu",
  "Elena Rusu",
  "Vlad Ciobanu",
  "Ioana Popescu",
  "Maria Enache",
  "Ioana Pavel",
  "Alexandru Luca",
];
// Cine nu e student: profesorii nu au cotă lunară, externii nu au cotă inclusă.
const ROLE_OF: Record<string, string> = { "Elena Rusu": "professor", "Vlad Ciobanu": "external" };
/** Contul suspendat are doar rezervări mai vechi de atâtea zile (după suspendare nu mai poate rezerva). */
const SUSPENDED_SINCE_DAYS = 5;
/**
 * Conturile suspendate de la pornirea mock-ului. Programul rezervărilor se uită la această listă,
 * nu la starea curentă: dacă suspenzi pe cineva din profil, rezervările lui nu dispar din orar.
 */
const SEED_SUSPENDED = new Set(["u-9"]);

type MockBooking = ReturnType<typeof seedBookings>[number];

/** Ziua săptămânii unei date: 0 = duminică, 1 = luni, …, 6 = sâmbătă. */
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/**
 * Lista de așteptare: doar joia, la fitness, unde 18:00 și 19:00 sunt ocupate.
 * Maria și Ioana Pavel așteaptă 18:00; Andrei are deja 18:00 și așteaptă 19:00 (mutare).
 * Intervalele trecute au expirat.
 */
function seedWaitlist(date: string): MockWaitlistEntry[] {
  if (weekdayOf(date) !== 4) return [];
  const rows: Array<[number, string, string, number, string | null]> = [
    [18, "u-7", "Maria Enache", 1, null],
    [18, "u-8", "Ioana Pavel", 2, null],
    [19, "u-1", "Andrei Munteanu", 1, `b-${date}-1`],
  ];
  return rows.map(([hour, userId, name, position, replaceBookingId], index) => {
    const endTime = at(date, hour + 1);
    return {
      id: `w-${date}-${index + 1}`,
      facilityId: FITNESS,
      user: { id: userId, name },
      startTime: at(date, hour),
      endTime,
      position,
      status: Date.parse(endTime) <= Date.now() ? "expired" : "active",
      replaceBookingId,
      offerExpiresAt: null,
      createdAt: new Date(Math.min(Date.parse(at(date, hour)) - 2 * 86_400_000, Date.now() - 3_600_000)).toISOString(),
    };
  });
}

/**
 * Programul săptămânal al rezervărilor: fiecare interval (facilitate, oră) și cine îl
 * rezervă în fiecare zi a săptămânii (1 = luni … 6 = sâmbătă; lipsă = liber).
 * Fiecare persoană rezervă de 2–4 ori pe săptămână, ca în realitate; lunea și joia sunt
 * zilele aglomerate (joi, la bazin, 18:00 are 3 culoare ocupate).
 * Poziția intervalului în listă dă id-ul și codul rezervării (b-<zi>-<n>, USV-LLZZ-<183 + n>),
 * deci codurile rămân aceleași ca înainte.
 */
const WEEKLY: Array<[string, number, Partial<Record<number, number>>]> = [
  [FITNESS, 18, { 1: 0, 4: 0, 5: 1 }], //       Andrei luni și joi, Daria vineri
  [FITNESS, 19, { 1: 1, 3: 6, 4: 1 }], //       Daria luni și joi, Maria miercuri
  [FITNESS, 20, { 1: 2, 3: 2, 5: 8 }], //       Radu luni și miercuri, Alexandru vineri (înainte de suspendare)
  [TEREN, 10, { 1: 4, 6: 4 }], //               Vlad luni și sâmbătă
  [SALA, 17, { 1: 3, 2: 3, 3: 3, 4: 3 }], //    Elena (cadru didactic) de luni până joi
  [BAZIN, 9, { 1: 7 }], //                      Ioana Pavel luni
  [BAZIN, 9, { 1: 5 }], //                      Ioana Popescu luni
  [BAZIN, 18, { 2: 5, 4: 7 }], //               Ioana Popescu marți, Ioana Pavel joi
  [BAZIN, 18, { 4: 4 }], //                     Vlad joi
  [BAZIN, 18, { 4: 6 }], //                     Maria joi
  [BAZIN, 18, {}], //                           (liber)
  // Anulată de utilizator (pentru fila „Anulate”; nu apare în orar).
  [SALA, 12, { 2: 5 }], //                      Ioana Popescu marți
];
/** Poziția intervalului anulat de utilizator în WEEKLY. */
const CANCELLED_SLOT = WEEKLY.length - 1;

/** Rezervările inițiale ale unei zile, după programul săptămânal (aceleași la fiecare pornire). */
function seedBookings(date: string) {
  const weekday = weekdayOf(date);
  const mmdd = date.slice(5, 7) + date.slice(8, 10);
  const suspendedFrom = addDays(today(), -SUSPENDED_SINCE_DAYS);
  const seeded = WEEKLY.flatMap(([facilityId, hour, byDay], index) => {
    const person = byDay[weekday];
    if (person === undefined) return [];
    const name = PEOPLE[person];
    // Contul suspendat nu mai are rezervări după suspendare.
    if (SEED_SUSPENDED.has(`u-${person + 1}`) && date > suspendedFrom) return [];
    const role = ROLE_OF[name] ?? "student";
    const booking = {
      id: `b-${date}-${index + 1}`,
      code: `USV-${mmdd}-${184 + index}`,
      facility: { id: facilityId, name: facilityName(facilityId), campus: "Campus USV" },
      user: { id: `u-${person + 1}`, name, role },
      startTime: at(date, hour),
      endTime: at(date, hour + 1),
      durationMinutes: 60,
      status: "confirmed" as string,
      usesIncludedQuota: role === "student",
      cancelledBy: null as string | null,
      cancelReason: null as string | null,
      cancelledAt: null as string | null,
      quotaRefunded: false,
      // Plata (KAN-93): tariful și prețul fixate la creare (studenți și cadre didactice: preț redus,
      // extern: preț întreg; prețurile din facilityStore) și starea plății.
      priceTier: (role === "external" ? "full" : "reduced") as "reduced" | "full",
      price: 0,
      paymentStatus: "succeeded" as PaymentState,
      paymentAttempts: 1,
      paymentFailure: null as string | null,
      card: index % 2 === 0 ? { brand: "visa", last4: "4242" } : { brand: "mastercard", last4: "4444" },
      refund: null as MockRefund | null,
    };
    const prices = storedFacility(facilityId);
    booking.price = prices ? (booking.priceTier === "reduced" ? prices.reducedPrice : prices.fullPrice) : 0;
    if (index === CANCELLED_SLOT) {
      booking.status = "cancelled";
      booking.cancelledBy = "user";
      booking.cancelReason = "Nu mai pot ajunge la ora rezervată.";
      // Anulată cu o zi înainte, dar niciodată „în viitor” față de momentul de acum. Pentru zilele
      // care urmează, momentul vine la 25 de minute după crearea rezervării (vezi bookingCreatedAt),
      // diferit pentru fiecare zi, ca jurnalul să nu aibă toate anulările la aceeași oră.
      const daysAhead = Math.max(0, Math.round((Date.parse(booking.startTime) - Date.now()) / 86_400_000));
      const latest = Date.now() - (71 + daysAhead * 37) * 60_000;
      booking.cancelledAt = new Date(Math.min(Date.parse(booking.startTime) - 86_400_000, latest)).toISOString();
      booking.quotaRefunded = booking.usesIncludedQuota;
      // Anulată de titular, cu mai mult de 2 ore înainte: plata i-a fost rambursată integral.
      settlePayment(booking, "user", booking.cancelReason, booking.cancelledAt);
    }
    return [booking];
  });
  // Mâine, prima rezervare așteaptă încă plata (o încercare cu cardul a fost refuzată).
  if (date === addDays(today(), 1)) {
    const waiting = seeded.find((b) => b.status === "confirmed");
    if (waiting) {
      waiting.status = "pending_payment";
      waiting.paymentStatus = "pending";
      waiting.paymentAttempts = 2;
      waiting.paymentFailure = "Cardul a fost refuzat de bancă.";
    }
  }
  return seeded;
}

// ---------------------------------------------------------------------------
// Plățile rezervărilor (KAN-93/96): GET /admin/payments/{paymentId} și
// POST /admin/payments/{paymentId}/refund. Plata unei rezervări are id-ul `pay-<rezervare>`.
// ---------------------------------------------------------------------------

/** Starea plății (`PaymentStatus` din contract). */
type PaymentState = "pending" | "succeeded" | "failed" | "expired" | "cancelled" | "refunded";

/** O rambursare integrală (`Refund`). */
type MockRefund = { amount: number; initiatedBy: string; reason: string | null; createdAt: string };

const lei = (amount: number) => ({ amount, currency: "RON" });

/**
 * Ce se întâmplă cu plata când rezervarea se anulează (ca în backend): o plată încasată se
 * rambursează integral, una în așteptare se anulează.
 */
function settlePayment(
  b: { price: number; paymentStatus: PaymentState; refund: MockRefund | null },
  initiatedBy: string,
  reason: string | null,
  when: string | null = null,
) {
  if (b.paymentStatus === "succeeded" && b.price > 0) {
    b.paymentStatus = "refunded";
    b.refund = { amount: b.price, initiatedBy, reason, createdAt: when ?? new Date().toISOString() };
  } else if (b.paymentStatus === "pending" || b.paymentStatus === "failed") {
    b.paymentStatus = "cancelled";
  }
}

function requireAdmin(token: string | null | undefined) {
  const role = mockRoleForToken(token);
  if (!role) fail(401, "UNAUTHENTICATED", "Autentifică-te cu contul USV.");
  if (role !== "administrator") fail(403, "FORBIDDEN", "Nu ai permisiunea necesară.");
}

/**
 * Momentul în care a fost făcută rezervarea: cu 3 zile înainte, dar niciodată „în viitor”.
 * Rezervările din zilele următoare primesc momente diferite din ultimele ore (în funcție
 * de zi și de numărul rezervării), ca jurnalul să nu aibă zeci de intrări la aceeași oră.
 * Folosit de detaliile rezervării și de jurnalul de acțiuni, ca să arate același moment.
 */
function bookingCreatedAt(b: MockBooking) {
  const index = Number(/-(\d+)$/.exec(b.id)?.[1] ?? 0);
  const daysAhead = Math.max(0, Math.round((Date.parse(b.startTime) - Date.now()) / 86_400_000));
  const latest = Date.now() - 3_600_000 - daysAhead * 37 * 60_000 - index * 3 * 60_000;
  return new Date(Math.min(Date.parse(b.startTime) - 3 * 86_400_000, latest)).toISOString();
}

/**
 * GET /admin/bookings/{bookingId}: rezervarea (Booking) și cota lunară a
 * utilizatorului (Quota). Ziua se află din id (b-AAAA-LL-ZZ-n).
 */
function bookingDetails(id: string) {
  const day = /^b-(\d{4}-\d{2}-\d{2})-\d+$/.exec(id)?.[1];
  if (day && validDate(day)) ensureDay(day);
  const booking = bookings.get(id);
  if (!booking) fail(404, "NOT_FOUND", "Rezervarea nu există.");

  const createdAt = bookingCreatedAt(booking);

  // Cota lunară: doar studenții au 4 rezervări incluse; profesorii nelimitat, externii fără cotă.
  const month = booking.startTime.slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const resetsOn = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`;
  const role = booking.user.role;
  const counted = [...bookings.values()].filter(
    (b) => b.user.id === booking.user.id && b.startTime.startsWith(month) && b.status !== "cancelled" && b.status !== "rejected",
  ).length;
  const used = Math.min(counted, 4);
  const userQuota =
    role === "student"
      ? { month, included: 4, used, remaining: 4 - used, resetsOn, priority: false, limitReached: used >= 4, appliesTo: "student" }
      : role === "professor"
        ? { month, included: null, used: counted, remaining: null, resetsOn, priority: true, limitReached: false, appliesTo: "professor_unlimited" }
        : { month, included: null, used: counted, remaining: null, resetsOn, priority: false, limitReached: false, appliesTo: "external_none" };

  return {
    ...bookingJson(booking),
    createdAt,
    updatedAt: booking.cancelledAt ?? createdAt,
    canCancel: booking.status === "confirmed" && Date.parse(booking.startTime) > Date.now(),
    userQuota,
  };
}

/**
 * POST /admin/bookings/{bookingId}/cancel — anulare administrativă.
 * Motiv obligatoriu (3–300); doar rezervările active și neîncheiate (altfel 409).
 * Restituie cota studenților; regula „cu 2 ore înainte” nu se aplică administratorului.
 */
function cancelBookingAsAdmin(id: string, raw: unknown) {
  const day = /^b-(\d{4}-\d{2}-\d{2})-\d+$/.exec(id)?.[1];
  if (day && validDate(day)) ensureDay(day);
  const booking = bookings.get(id);
  if (!booking) fail(404, "NOT_FOUND", "Rezervarea nu există.");
  if (!isObject(raw)) fail(400, "VALIDATION_ERROR", "Corpul cererii lipsește.");
  const reason = textField(raw, "reason", 3, 300, "Motivul");
  if (!ACTIVE_BOOKING.includes(booking.status) || Date.parse(booking.endTime) <= Date.now()) {
    fail(409, "BOOKING_NOT_ACTIVE", "Rezervarea nu mai este activă (a fost deja anulată sau s-a încheiat).");
  }
  booking.status = "cancelled";
  booking.cancelledBy = "administrator";
  booking.cancelReason = reason;
  booking.cancelledAt = new Date().toISOString();
  booking.quotaRefunded = booking.usesIncludedQuota;
  settlePayment(booking, "administrator", reason, booking.cancelledAt);
  // Locul eliberat se oferă primei persoane din coada acelui interval (30 de minute ca să răspundă).
  const next = [...waitlist.values()]
    .filter((w) => w.facilityId === booking.facility.id && w.startTime === booking.startTime && w.status === "active")
    .sort((a, b) => a.position - b.position)[0];
  if (next) {
    next.status = "offered";
    next.offerExpiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  }
  return {
    booking: bookingJson(booking),
    quotaRestored: booking.quotaRefunded,
    waitlistNotified: next ? 1 : 0,
    refund: booking.refund ? refundJson(booking, booking.refund) : null,
  };
}

/**
 * Statusul văzut de administrator: o rezervare confirmată care s-a încheiat devine
 * „completed” (Finalizată), ca în backend. Restul statusurilor rămân neschimbate.
 */
function shownStatus(b: MockBooking, now = Date.now()) {
  return b.status === "confirmed" && Date.parse(b.endTime) <= now ? "completed" : b.status;
}

/** Elimină diacriticele și literele mari, ca „radu” să găsească „Radu Ionescu”. */
const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Câte zile acoperă implicit fiecare filă, când nu se trimit `from` / `to` (doar în mock). */
const DEFAULT_SPAN = 13;

/**
 * GET /admin/bookings — lista rezervărilor, pe file (upcoming / history / cancelled),
 * cu căutare (`q`: nume sau cod), filtre (facilitate, utilizator, perioadă), paginare
 * și contoarele pentru file (`counts`).
 * Fără perioadă, mock-ul folosește un interval implicit în jurul zilei de azi
 * (backend-ul real caută în toate rezervările).
 */
function listBookings(query: URLSearchParams, facilityId: string | null) {
  const tab = query.get("tab") ?? "upcoming";
  if (!["upcoming", "history", "cancelled"].includes(tab)) fail(400, "VALIDATION_ERROR", "Filă necunoscută.");
  const page = Number(query.get("page") ?? 1);
  const pageSize = Number(query.get("pageSize") ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    fail(400, "VALIDATION_ERROR", "Paginare invalidă.");
  }
  const q = (query.get("q") ?? "").trim();
  if (q.length > 100) fail(400, "VALIDATION_ERROR", "Textul căutat este prea lung.");
  const userId = query.get("userId");
  const fromParam = query.get("from");
  const toParam = query.get("to");
  if ((fromParam && !validDate(fromParam)) || (toParam && !validDate(toParam)) || (fromParam && toParam && toParam < fromParam)) {
    fail(400, "VALIDATION_ERROR", "Interval de date invalid.");
  }

  const now = Date.now();
  const day = today();
  /** Intervalul de zile citit pentru o filă (cel cerut sau cel implicit). */
  const rangeFor = (t: string) => {
    const from = fromParam ?? (t === "upcoming" ? day : addDays(day, -DEFAULT_SPAN));
    const to = toParam ?? (t === "history" ? day : addDays(day, DEFAULT_SPAN));
    // Limităm intervalul citit, ca mock-ul să nu genereze luni întregi.
    return { from, to: to > addDays(from, 62) ? addDays(from, 62) : to };
  };
  const needle = normalize(q);
  /** Rezervările unei file, cu toate filtrele aplicate. */
  const itemsFor = (t: string) => {
    const { from, to } = rangeFor(t);
    const all: MockBooking[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) all.push(...bookingsOn(d));
    return all
      .filter((b) => !facilityId || b.facility.id === facilityId)
      .filter((b) => !userId || b.user.id === userId)
      .filter((b) => !needle || normalize(b.user.name).includes(needle) || normalize(b.code).includes(needle))
      .filter((b) =>
        t === "cancelled"
          ? b.status === "cancelled"
          : b.status !== "cancelled" && (t === "history" ? Date.parse(b.endTime) <= now : Date.parse(b.endTime) > now),
      )
      // Viitoare: cele mai apropiate întâi; istoric: cele mai recente întâi;
      // anulate: cele anulate cel mai recent întâi.
      .sort((a, b) =>
        t === "cancelled"
          ? (b.cancelledAt ?? b.startTime).localeCompare(a.cancelledAt ?? a.startTime) || a.id.localeCompare(b.id)
          : (t === "upcoming" ? 1 : -1) * a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id),
      );
  };

  const items = itemsFor(tab);
  const start = (page - 1) * pageSize;
  return {
    page,
    pageSize,
    totalItems: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
    counts: {
      upcoming: tab === "upcoming" ? items.length : itemsFor("upcoming").length,
      history: tab === "history" ? items.length : itemsFor("history").length,
      cancelled: tab === "cancelled" ? items.length : itemsFor("cancelled").length,
      // Contorul listei de așteptare folosește aceleași filtre (fără filă).
      waitlist: waitlistFor(query, facilityId).length,
    },
    items: items.slice(start, start + pageSize).map((b) => bookingJson(b, now)),
  };
}

/** Facilitatea unei înscrieri, în forma din contract. */
function waitlistJson(w: MockWaitlistEntry) {
  return {
    id: w.id,
    facility: { id: w.facilityId, name: facilityName(w.facilityId) },
    user: w.user,
    startTime: w.startTime,
    endTime: w.endTime,
    position: w.position,
    status: w.status,
    replaceBookingId: w.replaceBookingId,
    offerExpiresAt: w.offerExpiresAt,
    createdAt: w.createdAt,
  };
}

/**
 * Înscrierile care corespund filtrelor (q = nume, facilitate, perioadă). Fără perioadă,
 * mock-ul folosește azi + următoarele 13 zile (backend-ul real caută peste tot).
 */
function waitlistFor(query: URLSearchParams, facilityId: string | null) {
  const day = today();
  const fromParam = query.get("from");
  const toParam = query.get("to");
  if ((fromParam && !validDate(fromParam)) || (toParam && !validDate(toParam)) || (fromParam && toParam && toParam < fromParam)) {
    fail(400, "VALIDATION_ERROR", "Interval de date invalid.");
  }
  const from = fromParam ?? day;
  const toRaw = toParam ?? addDays(day, DEFAULT_SPAN);
  const to = toRaw > addDays(from, 62) ? addDays(from, 62) : toRaw;
  for (let d = from; d <= to; d = addDays(d, 1)) ensureDay(d);
  const needle = normalize((query.get("q") ?? "").trim());
  return [...waitlist.values()]
    .filter((w) => w.startTime.slice(0, 10) >= from && w.startTime.slice(0, 10) <= to)
    .filter((w) => !facilityId || w.facilityId === facilityId)
    .filter((w) => !needle || normalize(w.user.name).includes(needle))
    // În ordinea intervalului, apoi a poziției în coadă.
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.position - b.position);
}

/** GET /admin/waitlist — lista de așteptare (vedere administrator), paginată. */
function listWaitlist(query: URLSearchParams, facilityId: string | null) {
  const page = Number(query.get("page") ?? 1);
  const pageSize = Number(query.get("pageSize") ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    fail(400, "VALIDATION_ERROR", "Paginare invalidă.");
  }
  if ((query.get("q") ?? "").length > 100) fail(400, "VALIDATION_ERROR", "Textul căutat este prea lung.");
  const items = waitlistFor(query, facilityId);
  const start = (page - 1) * pageSize;
  return {
    page,
    pageSize,
    totalItems: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
    items: items.slice(start, start + pageSize).map(waitlistJson),
  };
}

/**
 * O celulă CSV sigură: ghilimelele se dublează, iar textele care încep cu = + - @
 * primesc un apostrof în față, ca Excel să nu le execute ca formule (CSV injection).
 */
function csvCell(value: unknown) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

const STATUS_RO: Record<string, string> = {
  in_verification: "În verificare",
  confirmed: "Confirmată",
  awaiting_transfer: "În așteptarea transferului",
  completed: "Finalizată",
  rejected: "Respinsă",
  cancelled: "Anulată",
};

/**
 * GET /admin/bookings/export — fișierul CSV al unei file (tab, perioadă, facilitate).
 * Contractul nu are căutare (`q`) la export. Mock-ul generează doar CSV.
 */
function exportBookings(query: URLSearchParams, facilityId: string | null) {
  const format = query.get("format") ?? "csv";
  if (format !== "csv" && format !== "xlsx") fail(400, "VALIDATION_ERROR", "Format necunoscut.");
  if (format === "xlsx") fail(400, "VALIDATION_ERROR", "Mock-ul generează doar fișiere CSV.");
  const tab = query.get("tab") ?? "upcoming";
  const rows: Array<Record<string, unknown>> = [];
  for (let page = 1; page <= 50; page += 1) {
    const pageQuery = new URLSearchParams({ tab, page: String(page), pageSize: "100" });
    for (const key of ["from", "to"]) {
      const value = query.get(key);
      if (value) pageQuery.set(key, value);
    }
    const result = listBookings(pageQuery, facilityId);
    rows.push(...(result.items as Array<Record<string, unknown>>));
    if (page >= result.totalPages) break;
  }
  const header = ["Cod", "Persoană", "Rol", "Facilitate", "Început", "Sfârșit", "Status", "Anulată de", "Motiv anulare"];
  const lines = rows.map((b) => {
    const user = b.user as { name: string; role: string };
    const facility = b.facility as { name: string };
    return [b.code, user.name, user.role, facility.name, b.startTime, b.endTime, STATUS_RO[String(b.status)] ?? b.status, b.cancelledBy, b.cancelReason]
      .map(csvCell)
      .join(";");
  });
  return {
    // BOM-ul (U+FEFF) face ca Excel să citească corect diacriticele.
    content: `\uFEFF${[header.map(csvCell).join(";"), ...lines].join("\r\n")}`,
    filename: `rezervari-${tab}-${today()}.csv`,
    type: "text/csv;charset=utf-8",
  };
}

// ---------------------------------------------------------------------------
// Rapoarte de activitate (GET /admin/reports/summary, /admin/reports/export)
// ---------------------------------------------------------------------------

/** Cea mai lungă perioadă acceptată (ca pe server: un an). */
const MAX_REPORT_DAYS = 366;

/**
 * GET /admin/reports/summary — ca pe server: rezervările care încep în perioadă
 * (viitoare / finalizate / anulate), pe facilități, și închiderile care încep în perioadă.
 * Doar numere, fără date personale.
 */
function reportSummary(query: URLSearchParams, facilityId: string | null) {
  const from = query.get("from");
  const to = query.get("to");
  if (!validDate(from) || !validDate(to)) fail(400, "VALIDATION_ERROR", "Parametrii from și to sunt obligatorii (YYYY-MM-DD).");
  if (to < from) fail(400, "VALIDATION_ERROR", "Data `to` nu poate fi înaintea datei `from`.");
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_REPORT_DAYS) fail(400, "VALIDATION_ERROR", `Perioada poate avea cel mult ${MAX_REPORT_DAYS} de zile.`);

  const now = Date.now();
  const counts = new Map<string, { upcoming: number; completed: number; cancelled: number }>();
  // Încasările (ca pe server, aproximativ): plățile încasate și rambursările rezervărilor din perioadă.
  const money = new Map<string, { collected: number; refunded: number }>();
  let reducedPriceBookings = 0;
  let fullPriceBookings = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const b of bookingsOn(d)) {
      if (facilityId && b.facility.id !== facilityId) continue;
      if (b.price > 0 && paymentPaidAt(b)) {
        const m = money.get(b.facility.id) ?? { collected: 0, refunded: 0 };
        m.collected += b.price;
        if (b.refund) m.refunded += b.refund.amount;
        money.set(b.facility.id, m);
        if (b.priceTier === "reduced") reducedPriceBookings += 1;
        else fullPriceBookings += 1;
      }
      const row = counts.get(b.facility.id) ?? { upcoming: 0, completed: 0, cancelled: 0 };
      if (b.status === "cancelled") row.cancelled += 1;
      else if (b.status === "rejected") continue;
      else if (Date.parse(b.endTime) > now) row.upcoming += 1;
      else row.completed += 1;
      counts.set(b.facility.id, row);
    }
  }
  const byFacility = allFacilities()
    .map((f) => f.id)
    .filter((id) => !facilityId || id === facilityId)
    .map((id) => {
      const c = counts.get(id) ?? { upcoming: 0, completed: 0, cancelled: 0 };
      const m = money.get(id) ?? { collected: 0, refunded: 0 };
      return {
        facilityId: id,
        facilityName: facilityName(id),
        ...c,
        total: c.upcoming + c.completed + c.cancelled,
        revenue: lei(m.collected - m.refunded),
      };
    });
  const collected = [...money.values()].reduce((t, m) => t + m.collected, 0);
  const refunded = [...money.values()].reduce((t, m) => t + m.refunded, 0);
  const closures = [...incidents.values()].filter(
    (i) => (!facilityId || i.facilityId === facilityId) && i.start.slice(0, 10) >= from && i.start.slice(0, 10) <= to,
  );
  const sum = (pick: (r: (typeof byFacility)[number]) => number) => byFacility.reduce((total, r) => total + pick(r), 0);
  return {
    period: { from, to },
    totals: {
      registered: sum((r) => r.total),
      upcomingConfirmed: sum((r) => r.upcoming),
      completed: sum((r) => r.completed),
      cancelled: sum((r) => r.cancelled),
    },
    byFacility,
    maintenance: {
      closures: closures.length,
      bookingsCancelled: closures.reduce((t, i) => t + i.affectedBookings, 0),
      quotasRefunded: closures.reduce((t, i) => t + i.quotasRefunded, 0),
      usersNotified: closures.reduce((t, i) => t + i.notifiedUsers, 0),
    },
    revenue: {
      collected: lei(collected),
      refunded: lei(refunded),
      net: lei(collected - refunded),
      reducedPriceBookings,
      fullPriceBookings,
    },
    note: "Date agregate, fără informații personale.",
  };
}

/** GET /admin/reports/export — raportul ca CSV (ca pe server; `pdf` / `xlsx` → 400). */
function exportReport(query: URLSearchParams, facilityId: string | null) {
  const format = query.get("format");
  if (format !== "csv" && format !== "pdf" && format !== "xlsx") fail(400, "VALIDATION_ERROR", "Format necunoscut.");
  // Fișierele PDF și XLSX le generează backend-ul real; mock-ul produce doar CSV.
  if (format !== "csv") fail(400, "VALIDATION_ERROR", "Fără backend se poate descărca doar CSV; PDF și XLSX vin de la server.");
  const report = reportSummary(query, facilityId);
  const { from, to } = report.period;
  const row = (cells: unknown[]) => cells.map(csvCell).join(";");
  const lines = [
    row(["Raport de activitate", `${from} – ${to}`]),
    "",
    row(["Facilitate", "Viitoare", "Finalizate", "Anulate", "Total"]),
    ...report.byFacility.map((r) => row([r.facilityName, r.upcoming, r.completed, r.cancelled, r.total])),
    row(["Total", report.totals.upcomingConfirmed, report.totals.completed, report.totals.cancelled, report.totals.registered]),
    "",
    row(["Închideri de mentenanță", "Rezervări anulate", "Cote restituite", "Utilizatori anunțați"]),
    row([report.maintenance.closures, report.maintenance.bookingsCancelled, report.maintenance.quotasRefunded, report.maintenance.usersNotified]),
    "",
    row([report.note]),
  ];
  return {
    content: `\uFEFF${lines.join("\r\n")}`,
    filename: `raport-activitate-${from}-${to}.csv`,
    type: "text/csv;charset=utf-8",
  };
}

// ---------------------------------------------------------------------------
// Utilizatori (directorul de administrare)
// ---------------------------------------------------------------------------

type MockUser = {
  id: string;
  name: string;
  email: string;
  role: "student" | "professor" | "external";
  faculty: string | null;
  department: string | null;
  identitySource: "sso" | "external_email";
  accessStatus: "active" | "suspended" | "unverified";
};

/**
 * Utilizatorii din mock: aceiași oameni ca în rezervări și lista de așteptare (aceleași id-uri),
 * plus un cont suspendat și unul extern neverificat, ca filtrele de acces să aibă ce arăta.
 * Administratorii nu apar în director (contractul numără doar studenți, cadre didactice, externi).
 */
const USERS: MockUser[] = [
  { id: "u-1", name: "Andrei Munteanu", email: "a.munteanu@student.usv.ro", role: "student", faculty: "Facultatea de Inginerie Electrică", department: null, identitySource: "sso", accessStatus: "active" },
  { id: "u-2", name: "Daria Stan", email: "d.stan@student.usv.ro", role: "student", faculty: "Facultatea de Educație Fizică și Sport", department: null, identitySource: "sso", accessStatus: "active" },
  { id: "u-3", name: "Radu Ionescu", email: "r.ionescu@student.usv.ro", role: "student", faculty: "Facultatea de Inginerie Electrică", department: null, identitySource: "sso", accessStatus: "active" },
  { id: "u-4", name: "Elena Rusu", email: "elena.rusu@usm.ro", role: "professor", faculty: null, department: "Departamentul de Educație Fizică", identitySource: "sso", accessStatus: "active" },
  { id: "u-5", name: "Vlad Ciobanu", email: "vlad.ciobanu@gmail.com", role: "external", faculty: null, department: null, identitySource: "external_email", accessStatus: "active" },
  { id: "u-6", name: "Ioana Popescu", email: "i.popescu@student.usv.ro", role: "student", faculty: "Facultatea de Litere și Științe ale Comunicării", department: null, identitySource: "sso", accessStatus: "active" },
  { id: "u-7", name: "Maria Enache", email: "m.enache@student.usv.ro", role: "student", faculty: "Facultatea de Economie, Administrație și Afaceri", department: null, identitySource: "sso", accessStatus: "active" },
  { id: "u-8", name: "Ioana Pavel", email: "i.pavel@student.usv.ro", role: "student", faculty: "Facultatea de Inginerie Alimentară", department: null, identitySource: "sso", accessStatus: "active" },
  { id: "u-9", name: "Alexandru Luca", email: "a.luca@student.usv.ro", role: "student", faculty: "Facultatea de Inginerie Electrică", department: null, identitySource: "sso", accessStatus: "suspended" },
  { id: "u-10", name: "Cristina Pop", email: "cristina.pop@yahoo.com", role: "external", faculty: null, department: null, identitySource: "external_email", accessStatus: "unverified" },
];

/** Textul din coloana „Verificare / acces”. */
function verificationLabel(u: MockUser) {
  const source = u.identitySource === "sso" ? "SSO USV" : "E-mail";
  const access = { active: u.identitySource === "sso" ? "activ" : "verificat", suspended: "suspendat", unverified: "neconfirmat" }[u.accessStatus];
  return `${source} · ${access}`;
}

/** Cota lunară (luna curentă) a unui utilizator, în forma `Quota` din contract. */
function userQuota(u: MockUser) {
  const month = today().slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const resetsOn = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`;
  const counted = [...bookings.values()].filter(
    (b) => b.user.id === u.id && b.startTime.startsWith(month) && b.status !== "cancelled" && b.status !== "rejected",
  ).length;
  if (u.role !== "student") {
    return { month, included: null, used: counted, remaining: null, resetsOn, priority: u.role === "professor", limitReached: false, appliesTo: u.role === "professor" ? "professor_unlimited" : "external_none" };
  }
  const used = Math.min(counted, 4);
  return { month, included: 4, used, remaining: 4 - used, resetsOn, priority: true, limitReached: used >= 4, appliesTo: "student" };
}

/** Rândul din director (`AdminUserRow` din contract). */
function userRow(u: MockUser) {
  const quota = userQuota(u);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    verification: verificationLabel(u),
    quotaLabel: quota.included === null ? (u.role === "professor" ? "Fără limită" : "Fără cotă inclusă") : `${quota.used} / ${quota.included} utilizate`,
    quota,
  };
}

/** Utilizatorii care corespund filtrelor (q = nume sau e-mail, rol, stare acces), după nume. */
function usersFor(query: URLSearchParams) {
  const role = query.get("role");
  if (role && !["student", "professor", "external", "administrator"].includes(role)) fail(400, "VALIDATION_ERROR", "Categorie necunoscută.");
  const access = query.get("accessStatus");
  if (access && !["active", "suspended", "unverified"].includes(access)) fail(400, "VALIDATION_ERROR", "Stare de acces necunoscută.");
  const q = (query.get("q") ?? "").trim();
  if (q.length > 100) fail(400, "VALIDATION_ERROR", "Textul căutat este prea lung.");
  const needle = normalize(q);
  // Cota se calculează din rezervările lunii curente: le generăm înainte.
  const month = today().slice(0, 8);
  for (let d = `${month}01`; d.startsWith(month.slice(0, 7)); d = addDays(d, 1)) ensureDay(d);
  return USERS.filter((u) => !role || u.role === role)
    .filter((u) => !access || u.accessStatus === access)
    .filter((u) => !needle || normalize(u.name).includes(needle) || normalize(u.email).includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name, "ro"));
}

/** GET /admin/users — directorul, paginat, cu totalurile pe categorii (pentru cardurile de sus). */
function listUsers(query: URLSearchParams) {
  const page = Number(query.get("page") ?? 1);
  const pageSize = Number(query.get("pageSize") ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    fail(400, "VALIDATION_ERROR", "Paginare invalidă.");
  }
  const items = usersFor(query);
  const start = (page - 1) * pageSize;
  return {
    page,
    pageSize,
    totalItems: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
    // Totalurile sunt pentru toată comunitatea, nu doar pentru filtrele alese.
    totals: {
      total: USERS.length,
      students: USERS.filter((u) => u.role === "student").length,
      professors: USERS.filter((u) => u.role === "professor").length,
      external: USERS.filter((u) => u.role === "external").length,
    },
    items: items.slice(start, start + pageSize).map(userRow),
  };
}

/** GET /admin/users/export — toți utilizatorii, CSV (contractul nu are filtre la export). */
function exportUsers(query: URLSearchParams) {
  const format = query.get("format") ?? "csv";
  if (format !== "csv" && format !== "xlsx") fail(400, "VALIDATION_ERROR", "Format necunoscut.");
  if (format === "xlsx") fail(400, "VALIDATION_ERROR", "Mock-ul generează doar fișiere CSV.");
  const header = ["Nume", "E-mail", "Categorie", "Facultate / departament", "Verificare / acces", "Cotă lunară"];
  const roleRo: Record<string, string> = { student: "Student", professor: "Cadru didactic", external: "Public extern" };
  const lines = usersFor(new URLSearchParams()).map((u) =>
    [u.name, u.email, roleRo[u.role], u.faculty ?? u.department ?? "", verificationLabel(u), userRow(u).quotaLabel].map(csvCell).join(";"),
  );
  return {
    content: `\uFEFF${[header.map(csvCell).join(";"), ...lines].join("\r\n")}`,
    filename: `utilizatori-${today()}.csv`,
    type: "text/csv;charset=utf-8",
  };
}

/** Campusul afișat în profil (toți utilizatorii din mock sunt la Suceava). */
const CAMPUS = "Campus Suceava";

/** Utilizatorul cu id-ul dat (404 dacă nu există). */
function findUser(id: string) {
  const user = USERS.find((u) => u.id === id);
  if (!user) fail(404, "NOT_FOUND", "Utilizatorul nu există.");
  return user;
}

/**
 * GET /admin/users/{userId} — profilul (`User` + `quota` + `lastLoginAt` din contract).
 * Telefonul e mascat, ca în backend. Contul neconfirmat nu s-a autentificat niciodată.
 */
function userProfile(id: string) {
  const u = findUser(id);
  // Cota se calculează din rezervările lunii curente: le generăm înainte (ca în director).
  usersFor(new URLSearchParams());
  const index = USERS.indexOf(u);
  // Ultima autentificare: câteva ore / zile în urmă, diferit pentru fiecare utilizator.
  const lastLoginAt = u.accessStatus === "unverified" ? null : new Date(Date.now() - (index * 19 + 2) * 3_600_000).toISOString();
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    mobileNumber: `07•• ••• ${String(200 + index * 7).padStart(3, "0")}`,
    faculty: u.faculty,
    department: u.department,
    campus: CAMPUS,
    identitySource: u.identitySource,
    // Acces prioritar: comunitatea USV (studenți și cadre didactice), nu publicul extern.
    priority: u.role !== "external",
    accessStatus: u.accessStatus,
    quota: userQuota(u),
    lastLoginAt,
  };
}

/**
 * GET /admin/users/{userId}/bookings — rezervările utilizatorului, paginate.
 * Întâi cele care urmează (cea mai apropiată prima), apoi cele trecute (cea mai recentă prima).
 * Mock-ul citește aceeași perioadă implicită ca lista de rezervări (±DEFAULT_SPAN zile).
 */
function userBookings(id: string, query: URLSearchParams) {
  findUser(id);
  const page = Number(query.get("page") ?? 1);
  const pageSize = Number(query.get("pageSize") ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    fail(400, "VALIDATION_ERROR", "Paginare invalidă.");
  }
  const now = Date.now();
  const day = today();
  const all: MockBooking[] = [];
  for (let d = addDays(day, -DEFAULT_SPAN); d <= addDays(day, DEFAULT_SPAN); d = addDays(d, 1)) all.push(...bookingsOn(d));
  const mine = all.filter((b) => b.user.id === id);
  const upcoming = mine.filter((b) => Date.parse(b.endTime) > now).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const past = mine.filter((b) => Date.parse(b.endTime) <= now).sort((a, b) => b.startTime.localeCompare(a.startTime));
  const items = [...upcoming, ...past];
  const start = (page - 1) * pageSize;
  return {
    page,
    pageSize,
    totalItems: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
    items: items.slice(start, start + pageSize).map((b) => bookingJson(b, now)),
  };
}

/** Schimbările de acces făcute din profil (apar în jurnal, cu administratorul ca autor). */
const accessChanges: Array<{
  id: string;
  occurredAt: string;
  type: string;
  title: string;
  description: string;
  actor: { id: string; name: string; role: string };
  facilityId: string | null;
  reference: string | null;
  result: string;
}> = [];

/**
 * PATCH /admin/users/{userId}/access — body { status: "active" | "suspended", reason } (motiv ≤ 300).
 * Nu schimbă identitatea sau cota. Un cont neconfirmat nu poate fi activat de aici (ar ocoli
 * confirmarea e-mailului); 400 și dacă starea cerută e deja cea actuală. Răspuns: `User`.
 */
function updateUserAccess(id: string, raw: unknown) {
  const u = findUser(id);
  if (!isObject(raw)) fail(400, "VALIDATION_ERROR", "Corpul cererii lipsește.");
  const status = raw.status;
  if (status !== "active" && status !== "suspended") fail(400, "VALIDATION_ERROR", "Starea trebuie să fie active sau suspended.");
  const reason = textField(raw, "reason", 3, 300, "Motivul");
  if (u.accessStatus === "unverified") fail(400, "VALIDATION_ERROR", "Contul nu este confirmat; accesul nu poate fi schimbat de aici.");
  if (u.accessStatus === status) {
    fail(400, "VALIDATION_ERROR", status === "suspended" ? "Accesul este deja suspendat." : "Accesul este deja activ.");
  }
  u.accessStatus = status;
  accessChanges.push({
    id: `log-access-${accessChanges.length + 1}`,
    occurredAt: new Date().toISOString(),
    type: "user_access_changed",
    title: status === "suspended" ? "Acces suspendat" : "Acces reactivat",
    description: `${u.name} · Motiv: ${reason}`,
    actor: ADMIN_ACTOR,
    facilityId: null,
    reference: u.id,
    result: status === "suspended" ? "Suspendat" : "Activ",
  });
  const profile = userProfile(id);
  // Răspunsul este `User` (fără cotă și fără ultima autentificare).
  return { ...profile, quota: undefined, lastLoginAt: undefined };
}

// ---------------------------------------------------------------------------
// Jurnalul de acțiuni (construit din rezervările din perioada mock-ului)
// ---------------------------------------------------------------------------

/** Contul de administrator din mock (cine apare ca autor al anulărilor administrative). */
const ADMIN_ACTOR = { id: "admin-1", name: "Administratorul Bazei Sportive", role: "administrator" };

const AUDIT_TYPES = [
  "maintenance_closure", "booking_cancelled", "quota_refunded", "notification_sent", "notification_failed",
  "notification_retried", "reservation_confirmed", "activity_created", "activity_updated", "activity_cancelled",
  "facility_reopened", "user_access_changed", "user_profile_viewed",
  "facility_created", "facility_updated", "facility_deactivated", "preferences_updated",
  "payment_succeeded", "payment_failed", "payment_refunded", "booking_released_early", "report_status_changed",
];

/** Rezultatul afișat pentru intrările din jurnalul incidentelor. */
const INCIDENT_RESULT: Record<string, string> = {
  maintenance_closure: "Blocare aplicată",
  booking_cancelled: "Rezervări anulate",
  notification_sent: "Notificări trimise",
  facility_reopened: "Facilitate redeschisă",
};

/** „Sală fitness · 26 nov., 18:00–19:00” — descrierea unei rezervări în jurnal. */
function bookingSummary(b: MockBooking) {
  const fmt = (iso: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ro-RO", { timeZone: TIMEZONE, ...options }).format(new Date(iso));
  const time = (iso: string) => fmt(iso, { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${b.facility.name} · ${fmt(b.startTime, { day: "numeric", month: "short" })}, ${time(b.startTime)}–${time(b.endTime)}`;
}

/** Intrările jurnalului pentru o rezervare: confirmarea și, dacă e cazul, anularea și cota restituită. */
/** Ziua (din ultima săptămână) a rezervării demo eliberate anticipat: ultima zi cu fitness la 18:00. */
function earlyReleaseDay() {
  for (let back = 1; back <= 7; back += 1) {
    const day = addDays(today(), -back);
    if ([1, 4, 5].includes(weekdayOf(day))) return day;
  }
  return addDays(today(), -1);
}

function auditForBooking(b: MockBooking) {
  const user = { id: b.user.id, name: b.user.name, role: b.user.role };
  const entries = [
    {
      id: `log-${b.id}-c`,
      occurredAt: bookingCreatedAt(b),
      type: "reservation_confirmed",
      title: "Rezervare confirmată",
      description: bookingSummary(b),
      actor: user,
      facilityId: b.facility.id,
      reference: b.code,
      result: b.usesIncludedQuota ? "Din cota lunară" : "Confirmată",
    },
  ];
  // Plata: încercarea refuzată, încasarea și rambursarea (aceleași momente ca în fereastra plății).
  if (b.paymentFailure) {
    entries.push({
      id: `log-${b.id}-pf`,
      occurredAt: new Date(Date.parse(bookingCreatedAt(b)) + 60_000).toISOString(),
      type: "payment_failed",
      title: "Plată eșuată",
      description: `${bookingSummary(b)} · ${b.paymentFailure}`,
      actor: user,
      facilityId: b.facility.id,
      reference: b.code,
      result: "Card refuzat",
    });
  }
  const paidAt = paymentPaidAt(b);
  if (paidAt) {
    entries.push({
      id: `log-${b.id}-ps`,
      occurredAt: paidAt,
      type: "payment_succeeded",
      title: "Plată reușită",
      description: `${bookingSummary(b)} · ${b.price.toFixed(2).replace(".", ",")} lei`,
      actor: user,
      facilityId: b.facility.id,
      reference: b.code,
      result: b.priceTier === "reduced" ? "Preț redus" : "Preț întreg",
    });
  }
  if (b.refund) {
    entries.push({
      id: `log-${b.id}-pr`,
      occurredAt: new Date(Date.parse(b.refund.createdAt) + 2000).toISOString(),
      type: "payment_refunded",
      title: "Plată rambursată",
      description: `${bookingSummary(b)}${b.refund.reason ? ` · Motiv: ${b.refund.reason}` : ""}`,
      actor: b.refund.initiatedBy === "user" ? user : ADMIN_ACTOR,
      facilityId: b.facility.id,
      reference: b.code,
      result: `${b.refund.amount.toFixed(2).replace(".", ",")} lei rambursați`,
    });
  }
  // Eliberare anticipată (KAN-40): rezervarea de la fitness, 18:00, din cea mai recentă zi trecută
  // în care există (luni, joi sau vineri), s-a încheiat mai devreme.
  if (b.status === "confirmed" && b.id === `b-${earlyReleaseDay()}-1`) {
    entries.push({
      id: `log-${b.id}-re`,
      occurredAt: new Date(Date.parse(b.endTime) - 25 * 60_000).toISOString(),
      type: "booking_released_early",
      title: "Rezervare eliberată anticipat",
      description: `${bookingSummary(b)} · restul intervalului a fost oferit listei de așteptare`,
      actor: user,
      facilityId: b.facility.id,
      reference: b.code,
      result: "Interval eliberat",
    });
  }
  if (b.status === "cancelled" && b.cancelledAt) {
    const actor = b.cancelledBy === "user" ? user : ADMIN_ACTOR;
    entries.push({
      id: `log-${b.id}-x`,
      occurredAt: b.cancelledAt,
      type: "booking_cancelled",
      title: "Rezervare anulată",
      description: `${bookingSummary(b)}${b.cancelReason ? ` · Motiv: ${b.cancelReason}` : ""}`,
      actor,
      facilityId: b.facility.id,
      reference: b.code,
      result: b.cancelledBy === "user" ? "Anulată de utilizator" : "Anulată de administrator",
    });
    if (b.quotaRefunded) {
      entries.push({
        id: `log-${b.id}-q`,
        // Cota se restituie imediat după anulare.
        occurredAt: new Date(Date.parse(b.cancelledAt) + 1000).toISOString(),
        type: "quota_refunded",
        title: "Cotă restituită",
        description: `${bookingSummary(b)} · 1 rezervare înapoi în cota lunară`,
        actor,
        facilityId: b.facility.id,
        reference: b.code,
        result: "Cotă restituită",
      });
    }
  }
  return entries;
}

/**
 * GET /admin/audit-log — filtre: date (ziua, în ora României), type, facilityId, actorId; paginat.
 * Cele mai noi intrări primele. Doar evenimentele care s-au întâmplat deja.
 */
function auditLog(query: URLSearchParams, facilityId: string | null) {
  const page = Number(query.get("page") ?? 1);
  const pageSize = Number(query.get("pageSize") ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    fail(400, "VALIDATION_ERROR", "Paginare invalidă.");
  }
  const date = query.get("date");
  if (date && !validDate(date)) fail(400, "VALIDATION_ERROR", "Parametrul date trebuie să fie o dată YYYY-MM-DD.");
  const type = query.get("type");
  if (type && !AUDIT_TYPES.includes(type)) fail(400, "VALIDATION_ERROR", "Tip de eveniment necunoscut.");
  const actorId = query.get("actorId");
  if (actorId && !/^[A-Za-z0-9_-]{1,64}$/.test(actorId)) fail(400, "VALIDATION_ERROR", "Identificator invalid.");

  const now = Date.now();
  const day = today();
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(new Date(iso));
  const all: Array<{ id: string; occurredAt: string; type: string; actor: { id: string } | null; facilityId: string | null }> = [
    ...accessChanges,
  ];
  for (let d = addDays(day, -DEFAULT_SPAN); d <= addDays(day, DEFAULT_SPAN); d = addDays(d, 1)) {
    for (const b of bookingsOn(d)) all.push(...auditForBooking(b));
  }
  // Jurnalul fiecărei închideri (blocare aplicată, rezervări anulate, notificări trimise).
  for (const i of incidents.values()) {
    for (const entry of i.log) {
      all.push({
        ...entry,
        id: entry.id.startsWith(i.id) ? entry.id : `${i.id}-${entry.id}`,
        actor: ADMIN_ACTOR,
        facilityId: i.facilityId,
        reference: i.code,
        result: INCIDENT_RESULT[entry.type] ?? entry.title,
      } as (typeof all)[number]);
    }
  }
  // Schimbările de stare ale sesizărilor (KAN-109).
  seedReports();
  all.push(...reportLog);
  const items = all
    .filter((e) => Date.parse(e.occurredAt) <= now)
    .filter((e) => !actorId || e.actor?.id === actorId)
    .filter((e) => !type || e.type === type)
    .filter((e) => !facilityId || e.facilityId === facilityId)
    .filter((e) => !date || dayOf(e.occurredAt) === date)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id));
  const start = (page - 1) * pageSize;
  return {
    page,
    pageSize,
    totalItems: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
    items: items.slice(start, start + pageSize),
  };
}

/** GET /admin/audit-log/export — jurnalul unei zile, CSV (contractul are doar `date`). */
function exportAuditLog(query: URLSearchParams) {
  const format = query.get("format") ?? "csv";
  if (format !== "csv") fail(400, "VALIDATION_ERROR", "Fără backend se poate descărca doar CSV.");
  const date = query.get("date");
  if (date && !validDate(date)) fail(400, "VALIDATION_ERROR", "Parametrul date trebuie să fie o dată YYYY-MM-DD.");
  const rows: Array<Record<string, unknown>> = [];
  for (let page = 1; page <= 100; page += 1) {
    const pageQuery = new URLSearchParams({ page: String(page), pageSize: "100" });
    if (date) pageQuery.set("date", date);
    const result = auditLog(pageQuery, null);
    rows.push(...(result.items as Array<Record<string, unknown>>));
    if (page >= result.totalPages) break;
  }
  const header = ["Moment", "Tip", "Eveniment", "Descriere", "Autor", "Referință", "Rezultat"];
  const lines = rows.map((e) =>
    [e.occurredAt, e.type, e.title, e.description, (e.actor as { name?: string } | null)?.name ?? "", e.reference, e.result]
      .map(csvCell)
      .join(";"),
  );
  return {
    content: `\uFEFF${[header.map(csvCell).join(";"), ...lines].join("\r\n")}`,
    filename: `jurnal-${date ?? today()}.csv`,
    type: "text/csv;charset=utf-8",
  };
}

// ---------------------------------------------------------------------------
// Livrarea notificărilor (GET /admin/notification-deliveries, retry)
// ---------------------------------------------------------------------------

type MockDelivery = {
  id: string;
  notificationId: string;
  channel: "email" | "in_app";
  status: "queued" | "sent" | "delivered" | "retrying" | "failed";
  reference: string;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
};

const deliveries = new Map<string, MockDelivery>();

/** Livrările de azi: un reminder pe e-mail în reîncercare și alerte deja livrate. */
function seedDeliveries() {
  if (deliveries.size > 0) return;
  const now = Date.now();
  const iso = (offsetMinutes: number) => new Date(now + offsetMinutes * 60_000).toISOString();
  const rows: MockDelivery[] = [
    { id: "dlv-1", notificationId: "ntf-1", channel: "email", status: "retrying", reference: `USV-${today().slice(5, 7)}${today().slice(8, 10)}-042`, attempts: 2, lastError: "Serverul de e-mail nu a răspuns la timp.", nextAttemptAt: iso(1), createdAt: iso(-30) },
    { id: "dlv-2", notificationId: "ntf-2", channel: "email", status: "delivered", reference: "INC-204", attempts: 1, lastError: null, nextAttemptAt: null, createdAt: iso(-140) },
    { id: "dlv-3", notificationId: "ntf-3", channel: "email", status: "delivered", reference: "INC-204", attempts: 1, lastError: null, nextAttemptAt: null, createdAt: iso(-145) },
  ];
  for (const row of rows) deliveries.set(row.id, row);
}

function findDelivery(id: string): MockDelivery {
  seedDeliveries();
  const delivery = deliveries.get(id);
  if (!delivery) fail(404, "NOT_FOUND", "Livrarea nu există.");
  return delivery;
}

/** GET /admin/notification-deliveries — cele mai noi primele, cu `pendingRetryCount`. */
function listDeliveries(query: URLSearchParams) {
  seedDeliveries();
  const status = query.get("status");
  const items = [...deliveries.values()]
    .filter((d) => !status || d.status === status)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    page: 1,
    pageSize: 100,
    totalItems: items.length,
    totalPages: 1,
    pendingRetryCount: [...deliveries.values()].filter((d) => d.status === "retrying" || d.status === "queued").length,
    items,
  };
}

/** POST /admin/notification-deliveries/{id}/retry — retrimite acum; 409 dacă e deja livrată. */
function retryDelivery(id: string) {
  const delivery = findDelivery(id);
  if (delivery.status === "delivered" || delivery.status === "sent") fail(409, "ALREADY_DELIVERED", "Notificarea a fost deja livrată.");
  delivery.status = "sent";
  delivery.attempts += 1;
  delivery.lastError = null;
  delivery.nextAttemptAt = null;
  accessChanges.push({
    id: `log-retry-${delivery.id}-${delivery.attempts}`,
    occurredAt: new Date().toISOString(),
    type: "notification_retried",
    title: "Notificare retrimisă",
    description: `${delivery.reference} · ${MOCK_CHANNEL_LABEL[delivery.channel] ?? delivery.channel}`,
    actor: ADMIN_ACTOR,
    facilityId: null,
    reference: delivery.reference,
    result: "Retrimisă",
  });
  return delivery;
}

// ---------------------------------------------------------------------------
// Facilități (KAN-82): POST /admin/facilities, PUT / DELETE /admin/facilities/{facilityId}
// Aceleași reguli și coduri de eroare ca `app/schemas/admin_facility.py` și
// `app/services/admin_facility_service.py` din backend.
// ---------------------------------------------------------------------------

const SPORT_CODES = Object.keys(SPORT_LABELS) as SportCode[];
const AMENITY_CODES = Object.keys(AMENITY_LABELS) as AmenityCode[];
/** Câmpurile din `FacilityWrite`; orice alt câmp (ex. `id`, `isActive`) → 400, ca în backend. */
const FACILITY_FIELDS = new Set([
  "name", "description", "campus", "imageUrl", "sports", "amenities",
  "openingTime", "closingTime", "fullPrice", "reducedPrice", "capacity",
]);
const FACILITY_MAX_CAPACITY = 50;
const FACILITY_MAX_PRICE = 10_000;
/** Câte zile în viitor verificăm rezervările (mock-ul le creează zi cu zi). */
const FACILITY_CHECK_DAYS = 14;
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

/** „Sală  de Sport” și „sala de sport” sunt același nume (fără diacritice, litere mari, spații în plus). */
const facilityNameKey = (name: string) => normalize(name).split(/\s+/).filter(Boolean).join(" ");

/** Un text pe un singur rând, cu spațiile strânse; `null` dacă e prea scurt / lung sau are caractere de control. */
function singleLineText(value: unknown, min: number, max: number): string | null {
  if (typeof value !== "string" || hasControlChars(value)) return null;
  const cleaned = value.split(/\s+/).filter(Boolean).join(" ");
  return cleaned.length >= min && cleaned.length <= max ? cleaned : null;
}

/** Lista de coduri (sporturi sau dotări), fără dubluri; `null` dacă apare un cod necunoscut. */
function codeList<T extends string>(value: unknown, allowed: readonly T[]): T[] | null {
  if (!Array.isArray(value) || value.some((code) => !(allowed as readonly unknown[]).includes(code))) return null;
  return [...new Set(value as T[])];
}

/** Un preț în lei: 0–10 000, cu cel mult două zecimale. */
function priceValue(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > FACILITY_MAX_PRICE) return null;
  return Math.abs(Math.round(value * 100) - value * 100) < 1e-6 ? Math.round(value * 100) / 100 : null;
}

/** Verifică un corp `FacilityWrite`. `existing` = facilitatea editată (PUT): `capacity` lipsă rămâne neschimbată. */
function parseFacilityBody(raw: unknown, existing?: StoredFacility): Omit<StoredFacility, "id" | "number" | "active"> {
  if (!isObject(raw)) fail(400, "VALIDATION_ERROR", "Corpul cererii lipsește.");
  const unknownField = Object.keys(raw).find((key) => !FACILITY_FIELDS.has(key));
  if (unknownField) fail(400, "VALIDATION_ERROR", `Câmpul „${unknownField}” nu este permis.`);

  const name = singleLineText(raw.name, 2, 100);
  if (!name) fail(400, "VALIDATION_ERROR", "Numele: între 2 și 100 de caractere, pe un singur rând.");

  let description: string | null = null;
  if (raw.description !== undefined && raw.description !== null) {
    if (typeof raw.description !== "string" || hasControlChars(raw.description, true) || raw.description.trim().length > 500) {
      fail(400, "VALIDATION_ERROR", "Descrierea: cel mult 500 de caractere.");
    }
    description = raw.description.trim() || null;
  }

  let campus = DEFAULT_CAMPUS;
  if (raw.campus !== undefined && raw.campus !== null) {
    const value = singleLineText(raw.campus, 2, 150);
    if (!value) fail(400, "VALIDATION_ERROR", "Campusul: între 2 și 150 de caractere.");
    campus = value;
  }

  let imageUrl: string | null = null;
  if (raw.imageUrl !== undefined && raw.imageUrl !== null) {
    let url: URL | null = null;
    try {
      url = typeof raw.imageUrl === "string" && raw.imageUrl.length <= 500 ? new URL(raw.imageUrl) : null;
    } catch {
      url = null;
    }
    // Doar adrese web: fără `javascript:`, `data:` sau `file:`.
    if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) {
      fail(400, "VALIDATION_ERROR", "Imaginea trebuie să fie o adresă http(s) de cel mult 500 de caractere.");
    }
    imageUrl = url.href;
  }

  const sports = codeList(raw.sports, SPORT_CODES);
  if (!sports || sports.length === 0) fail(400, "VALIDATION_ERROR", "Alege cel puțin un sport din listă.");
  const amenities = raw.amenities === undefined ? [] : codeList(raw.amenities, AMENITY_CODES);
  if (!amenities) fail(400, "VALIDATION_ERROR", "Dotare necunoscută.");

  const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
  const { openingTime, closingTime } = raw;
  if (typeof openingTime !== "string" || typeof closingTime !== "string" || !clock.test(openingTime) || !clock.test(closingTime)) {
    fail(400, "VALIDATION_ERROR", "Programul trebuie dat ca HH:MM.");
  }
  if (!openingTime.endsWith(":00") || !closingTime.endsWith(":00")) {
    fail(400, "VALIDATION_ERROR", "Programul trebuie să înceapă și să se termine la ore fixe (ex. 08:00–21:00).");
  }
  if (closingTime <= openingTime) fail(400, "VALIDATION_ERROR", "Ora de închidere trebuie să fie după ora de deschidere.");

  const fullPrice = priceValue(raw.fullPrice);
  const reducedPrice = priceValue(raw.reducedPrice);
  if (fullPrice === null || reducedPrice === null) {
    fail(400, "VALIDATION_ERROR", "Prețurile: între 0 și 10 000 de lei, cu cel mult două zecimale.");
  }
  if (reducedPrice > fullPrice) fail(400, "INVALID_PRICING", "Prețul redus nu poate fi mai mare decât prețul întreg.");

  let capacity = existing?.capacity ?? 1;
  if (raw.capacity !== undefined && raw.capacity !== null) {
    if (typeof raw.capacity !== "number" || !Number.isInteger(raw.capacity) || raw.capacity < 1 || raw.capacity > FACILITY_MAX_CAPACITY) {
      fail(400, "VALIDATION_ERROR", `Capacitatea: un număr întreg între 1 și ${FACILITY_MAX_CAPACITY}.`);
    }
    capacity = raw.capacity;
  }

  return { name, description, campus, imageUrl, sports, amenities, openingTime, closingTime, capacity, fullPrice, reducedPrice };
}

/** Numele nu poate repeta numele altei facilități (nici al uneia dezactivate) → 409 FACILITY_NAME_TAKEN. */
function ensureUniqueFacilityName(name: string, excludeId?: string) {
  const wanted = facilityNameKey(name);
  const other = allFacilities().find((f) => f.id !== excludeId && facilityNameKey(f.name) === wanted);
  if (other) fail(409, "FACILITY_NAME_TAKEN", `Există deja o facilitate cu numele „${other.name}”.`);
}

function findStoredFacility(id: string): StoredFacility {
  const facility = storedFacility(id);
  if (!facility) fail(404, "NOT_FOUND", `Facilitatea ${id} nu există.`);
  return facility;
}

/** Rezervările active ale facilității care nu s-au încheiat (din următoarele 14 zile ale mock-ului). */
function futureActiveBookings(facilityId: string) {
  const start = today();
  for (let day = 0; day < FACILITY_CHECK_DAYS; day += 1) ensureDay(addDays(start, day));
  const now = Date.now();
  return [...bookings.values()].filter(
    (b) => b.facility.id === facilityId && ACTIVE_BOOKING.includes(b.status) && Date.parse(b.endTime) > now,
  );
}

/** Programul nou trebuie să cuprindă rezervările și activitățile USV neîncheiate → altfel 409 FACILITY_HOURS_CONFLICT. */
function ensureHoursFit(facility: StoredFacility, next: { openingTime: string; closingTime: string }) {
  if (facility.openingTime === next.openingTime && facility.closingTime === next.closingTime) return;
  const open = Number(next.openingTime.slice(0, 2));
  const close = Number(next.closingTime.slice(0, 2));
  const outside = (from: number, to: number) => from < open || to > close;
  const affectedBookings = futureActiveBookings(facility.id).filter((b) => outside(hourOf(b.startTime), hourOf(b.endTime))).length;
  const start = today();
  const affectedActivities = [...activities.values()].filter(
    (a) =>
      a.status === "published" &&
      a.facilityId === facility.id &&
      outside(a.from, a.to) &&
      occurrences(a).some((date) => date >= start),
  ).length;
  if (affectedBookings || affectedActivities) {
    fail(
      409,
      "FACILITY_HOURS_CONFLICT",
      "Programul nou lasă în afară rezervări sau activități USV care nu s-au încheiat. Anulează-le sau mută-le întâi.",
    );
  }
}

/** Capacitatea nu poate scădea sub rezervările dintr-un interval → altfel 409 FACILITY_CAPACITY_CONFLICT. */
function ensureCapacityFits(facility: StoredFacility, capacity: number) {
  if (capacity >= facility.capacity) return;
  const perSlot = new Map<string, number>();
  for (const b of futureActiveBookings(facility.id)) perSlot.set(b.startTime, (perSlot.get(b.startTime) ?? 0) + 1);
  const taken = Math.max(0, ...perSlot.values());
  if (taken > capacity) {
    fail(409, "FACILITY_CAPACITY_CONFLICT", `Există un interval cu ${taken} rezervări active; capacitatea nu poate fi mai mică.`);
  }
}

/** POST /admin/facilities → 201 cu facilitatea creată (forma `Facility`). */
function createFacility(raw: unknown) {
  const values = parseFacilityBody(raw);
  ensureUniqueFacilityName(values.name);
  return facilityResponse(addFacility(values).id);
}

/** PUT /admin/facilities/{facilityId} → facilitatea actualizată. Merge și pentru una dezactivată, ca în backend. */
function updateFacility(id: string, raw: unknown) {
  const facility = findStoredFacility(id);
  const values = parseFacilityBody(raw, facility);
  ensureUniqueFacilityName(values.name, id);
  ensureHoursFit(facility, values);
  ensureCapacityFits(facility, values.capacity);
  replaceFacility(id, values);
  return facilityResponse(id);
}

/** DELETE /admin/facilities/{facilityId} → 204. Dezactivare („soft delete”): istoricul rămâne. */
function removeFacility(id: string) {
  const facility = findStoredFacility(id);
  if (!facility.active) fail(409, "FACILITY_ALREADY_INACTIVE", "Facilitatea este deja dezactivată.");
  const future = futureActiveBookings(id).length;
  if (future > 0) {
    fail(
      409,
      "FACILITY_HAS_FUTURE_BOOKINGS",
      `Facilitatea are ${future} rezervări active care nu s-au încheiat. Anulează-le întâi (anulare administrativă sau închidere de mentenanță), ca utilizatorii să fie anunțați.`,
    );
  }
  // Cine mai aștepta un loc aici nu îl mai poate primi.
  for (const entry of waitlist.values()) {
    if (entry.facilityId === id && (entry.status === "active" || entry.status === "offered")) entry.status = "expired";
  }
  deactivateFacility(id);
  return undefined;
}

// ---------------------------------------------------------------------------
// Importul orarului din CSV (KAN-106): POST /admin/activities/import/preview și
// POST /admin/activities/import[?resolveConflicts=true]. Aceleași reguli și coduri
// ca `app/services/activity_import_service.py`; fiecare rând trece prin aceeași
// verificare ca adăugarea manuală (parseActivityBody + conflictsFor).
// ---------------------------------------------------------------------------

const IMPORT_MAX_CHARS = 512 * 1024;
const IMPORT_MAX_ROWS = 500;
const IMPORT_REQUIRED = ["nume", "tip", "facilitate", "organizator", "data", "ora_inceput", "ora_sfarsit"];
const IMPORT_OPTIONAL = ["repetare", "pana_la", "mesaj_calendar"];
const IMPORT_TYPES: Record<string, "course" | "event"> = { curs: "course", course: "course", eveniment: "event", event: "event" };
const IMPORT_RECURRENCE: Record<string, "none" | "weekly"> = {
  "": "none", o_data: "none", odata: "none", o_singura_data: "none", none: "none", nu: "none",
  saptamanal: "weekly", weekly: "weekly",
};

/** Ca `normalize` din backend: fără diacritice, litere mici, `_` în loc de spații și cratime. */
const importKey = (value: string) => normalize(value.trim()).replace(/[\s-]+/g, "_");

/** Desparte textul CSV în rânduri și celule (cu ghilimele, ca modulul `csv` din Python). */
function csvRows(content: string, delimiter: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  for (let i = 0; i < content.length; i += 1) {
    const char = content[i];
    if (quoted) {
      if (char === '"' && content[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else {
        if (char === "\n") line += 1;
        cell += char;
      }
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      cells.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && content[i + 1] === "\n") i += 1;
      cells.push(cell);
      rows.push({ line, cells });
      cells = [];
      cell = "";
      line += 1;
    } else cell += char;
  }
  if (cell !== "" || cells.length > 0) rows.push({ line, cells: [...cells, cell] });
  return rows;
}

/** „2027-02-22” sau „22.02.2027” → „2027-02-22”; altfel null. */
function importDate(value: string): string | null {
  const v = value.trim();
  const dotted = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(v);
  const iso = dotted ? `${dotted[3]}-${dotted[2]}-${dotted[1]}` : v;
  return validDate(iso) ? iso : null;
}

/** „9:00” / „10:00” → { hour, minute }; altfel null. */
function importTime(value: string): { hour: number; minute: number } | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return match ? { hour: Number(match[1]), minute: Number(match[2]) } : null;
}

type ImportRowJson = {
  row: number;
  status: "ok" | "conflict" | "error";
  name: string | null;
  facilityId: string | null;
  facilityName: string | null;
  startTime: string | null;
  endTime: string | null;
  occurrences: number;
  affectedBookings: number;
  errors: string[];
};

/** Citește și verifică fișierul. `bodies` = corpurile ActivityCreate ale rândurilor corecte. */
function checkImport(content: unknown) {
  const text = typeof content === "string" ? content.replace(/^﻿/, "") : "";
  if (text.length > IMPORT_MAX_CHARS) fail(413, "FILE_TOO_LARGE", "Fișierul este prea mare (cel mult 512 KB).");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  if (!firstLine.trim()) fail(422, "EMPTY_FILE", "Fișierul este gol.");
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const [headerRow, ...dataRows] = csvRows(text, delimiter);
  const header = headerRow.cells.map(importKey);
  const missing = IMPORT_REQUIRED.filter((name) => !header.includes(name));
  if (missing.length > 0) {
    fail(
      422,
      "INVALID_CSV_HEADER",
      `Lipsesc coloanele: ${missing.join(", ")}. Antetul trebuie să conțină: ${[...IMPORT_REQUIRED, ...IMPORT_OPTIONAL].join(", ")}.`,
    );
  }
  const filled = dataRows.filter((r) => r.cells.some((c) => c.trim()));
  if (filled.length > IMPORT_MAX_ROWS) fail(422, "TOO_MANY_ROWS", `Fișierul are prea multe rânduri (cel mult ${IMPORT_MAX_ROWS}).`);
  if (filled.length === 0) fail(422, "EMPTY_FILE", "Fișierul nu are niciun rând de date.");

  const rows: ImportRowJson[] = [];
  const bodies = new Map<number, Json>();
  const affectedIds = new Set<string>();
  // Aparițiile rândurilor corecte de până acum: facilitate, zi, ore și rândul din fișier.
  const taken: { facilityId: string; date: string; from: number; to: number; row: number }[] = [];

  for (const { line, cells } of filled) {
    const record = Object.fromEntries(header.map((name, i) => [name, (cells[i] ?? "").trim()]));
    const out: ImportRowJson = {
      row: line, status: "error", name: record.nume || null, facilityId: null, facilityName: null,
      startTime: null, endTime: null, occurrences: 0, affectedBookings: 0, errors: [],
    };
    rows.push(out);
    const errors = out.errors;

    if (record.nume.length < 3 || record.nume.length > 150) errors.push("Numele trebuie să aibă între 3 și 150 de caractere.");
    if (record.organizator.length < 1 || record.organizator.length > 150) errors.push("Organizatorul este obligatoriu (cel mult 150 de caractere).");
    const message = record.mesaj_calendar ?? "";
    if (message.length > 200) errors.push("Mesajul din calendar are cel mult 200 de caractere.");
    const type = IMPORT_TYPES[importKey(record.tip)];
    if (!type) errors.push("Tipul trebuie să fie „curs” sau „eveniment”.");
    const facility = allFacilities().find((f) => importKey(f.name) === importKey(record.facilitate) || f.id === record.facilitate);
    if (!facility) errors.push(`Facilitatea „${record.facilitate}” nu există.`);
    const date = importDate(record.data);
    if (!date) errors.push("Data trebuie scrisă AAAA-LL-ZZ sau ZZ.LL.AAAA.");
    const start = importTime(record.ora_inceput);
    const end = importTime(record.ora_sfarsit);
    if (!start || !end) errors.push("Orele trebuie scrise HH:MM (de ex. 10:00).");
    const frequency = IMPORT_RECURRENCE[importKey(record.repetare ?? "")];
    let until: string | null = null;
    if (!frequency) errors.push("Repetarea trebuie să fie goală, „o data” sau „saptamanal”.");
    else if (frequency === "weekly") {
      until = importDate(record.pana_la ?? "");
      if (!until) errors.push("Pentru repetare săptămânală completează „pana_la” (AAAA-LL-ZZ sau ZZ.LL.AAAA).");
    }
    if (errors.length > 0 || !facility || !date || !start || !end || !type || !frequency) continue;
    if (start.minute !== 0 || end.minute !== 0) {
      errors.push("Activitățile încep și se termină la ore fixe (ex. 10:00).");
      continue;
    }

    // Aceeași verificare ca la „Adaugă activitate USV” (ore, zi, repetare, facilitate activă).
    const body: Json = {
      name: record.nume,
      type,
      facilityId: facility.id,
      organizer: record.organizator,
      startTime: at(date, start.hour),
      endTime: at(date, end.hour),
      recurrence: { frequency, until },
      calendarMessage: message,
    };
    let input: ReturnType<typeof parseActivityBody>;
    try {
      if (!facility.active) fail(422, "FACILITY_INACTIVE", "Facilitatea este dezactivată.");
      input = parseActivityBody(body);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Rând invalid.");
      continue;
    }
    const days = occurrences(input);
    out.facilityId = facility.id;
    out.facilityName = facility.name;
    out.startTime = at(date, start.hour);
    out.endTime = at(date, end.hour);
    out.occurrences = days.length;

    const { affected, overlapping, maintenance } = conflictsFor(input);
    if (overlapping.length > 0 || maintenance) {
      errors.push("Se suprapune cu o activitate USV existentă sau cu o blocare de mentenanță.");
      continue;
    }
    const clash = taken.find(
      (t) => t.facilityId === facility.id && days.includes(t.date) && overlaps(t.from, t.to, input.from, input.to),
    );
    if (clash) {
      errors.push(`Se suprapune cu rândul ${clash.row} din fișier.`);
      continue;
    }
    for (const day of days) taken.push({ facilityId: facility.id, date: day, from: input.from, to: input.to, row: line });
    const ids = new Set(affected.map((b) => b.id));
    ids.forEach((id) => affectedIds.add(id));
    out.affectedBookings = ids.size;
    out.status = ids.size > 0 ? "conflict" : "ok";
    bodies.set(line, body);
  }

  // Rambursările estimate: prețul fiecărei rezervări anulate (redus pentru cota studenților).
  const affectedBookings = [...affectedIds].map((id) => bookings.get(id)!).filter(Boolean);
  const refundTotal = affectedBookings.reduce((sum, b) => {
    const f = storedFacility(b.facility.id);
    return sum + (f ? (b.usesIncludedQuota ? f.reducedPrice : f.fullPrice) : 0);
  }, 0);
  const errorRows = rows.filter((r) => r.status === "error").length;
  return {
    preview: {
      totalRows: rows.length,
      okRows: rows.filter((r) => r.status === "ok").length,
      conflictRows: rows.filter((r) => r.status === "conflict").length,
      errorRows,
      canImport: errorRows === 0,
      affectedBookings: affectedIds.size,
      paymentsToRefund: affectedBookings.filter((b) => {
        const f = storedFacility(b.facility.id);
        return f !== undefined && (b.usesIncludedQuota ? f.reducedPrice : f.fullPrice) > 0;
      }).length,
      refundTotal: { amount: Math.round(refundTotal * 100) / 100, currency: "RON" },
      rows,
    },
    bodies,
  };
}

/** POST /admin/activities/import/preview — nu modifică nimic. */
function previewImport(content: unknown) {
  return checkImport(content).preview;
}

/** POST /admin/activities/import — totul sau nimic (toate rândurile sunt verificate înainte). */
function importSchedule(content: unknown, resolveConflicts: boolean) {
  const { preview, bodies } = checkImport(content);
  if (!preview.canImport) {
    fail(422, "IMPORT_HAS_ERRORS", `Fișierul are ${preview.errorRows} rânduri cu erori. Corectează-le și încearcă din nou.`);
  }
  if (preview.affectedBookings > 0 && !resolveConflicts) {
    fail(
      409,
      "ACTIVITY_CONFLICTS_WITH_BOOKINGS",
      `Orarul se suprapune cu ${preview.affectedBookings} rezervări. Confirmă anularea lor pentru a importa.`,
    );
  }
  // Rândurile nu se suprapun între ele (verificat mai sus), deci fiecare se poate publica.
  const created = [...bodies.values()].map((body) => createActivity({ ...body, resolveConflicts: true }));
  return { created: created.length, cancelledBookings: preview.affectedBookings, activities: created };
}

// ---------------------------------------------------------------------------
// Raportul lunar pe e-mail (KAN-113): GET /admin/reports/monthly și
// POST /admin/reports/monthly/send-now?month=YYYY-MM. În backend, raportul lunii
// trecute pleacă automat pe 1 ale lunii către fiecare administrator activ.
// ---------------------------------------------------------------------------

/** Luna `month` (YYYY-MM) mutată cu `delta` luni. */
function shiftMonth(month: string, delta: number) {
  const [year, m] = month.split("-").map(Number);
  const total = year * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/**
 * Istoricul trimiterilor pentru ultimele 4 luni: raportul lunii L pleacă pe 1 ale lunii L+1
 * la 07:00. Al doilea administrator (Mihai Ionescu) are o trimitere eșuată, ca starea
 * „Eșuată” să poată fi văzută în pagină.
 */
function monthlyHistory() {
  const current = today().slice(0, 7);
  const admins = [
    { id: "4", name: "Administratorul Bazei Sportive" },
    { id: "11", name: "Mihai Ionescu" },
  ];
  return [1, 2, 3, 4].flatMap((back) => {
    const month = shiftMonth(current, -back);
    const sentAt = at(`${shiftMonth(month, 1)}-01`, 7);
    return admins.map((admin) => {
      const failed = back === 1 && admin.id === "11";
      return {
        month,
        adminId: admin.id,
        adminName: admin.name,
        status: failed ? "failed" : "sent",
        attempts: failed ? 5 : 1,
        lastError: failed ? "Serverul de e-mail nu a răspuns (timeout)." : null,
        sentAt: failed ? null : sentAt,
      };
    });
  });
}

/** „Trimite-mi acum”: doar administratorului curent; mock-ul simulează e-mailul (`delivered: false`). */
function sendMonthlyNow(query: URLSearchParams) {
  const raw = query.get("month");
  if (raw !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) {
    fail(400, "VALIDATION_ERROR", "Parametrul month trebuie să fie de forma YYYY-MM.");
  }
  const month = raw ?? shiftMonth(today().slice(0, 7), -1);
  return { month, sentTo: "admin@usv.ro", delivered: false };
}

// ---------------------------------------------------------------------------
// Gradul de ocupare (KAN-112): GET /admin/reports/occupancy?from=&to=[&facilityId=]
// Aceleași calcule ca `app/services/occupancy_service.py`: ore-loc din program,
// blocate (activități USV, mentenanță), rezervate (confirmate / finalizate).
// ---------------------------------------------------------------------------

const OCCUPANCY_MAX_DAYS = 92;
const OCCUPANCY_WEEKDAYS = ["Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă", "Duminică"];
const OCCUPANCY_RANKED = 3;

type OccCounter = { places: number; blocked: number; booked: number };
const occCounter = (): OccCounter => ({ places: 0, blocked: 0, booked: 0 });

/** Totalurile unui contor, ca `Counter.totals()` din backend. */
function occTotals(c: OccCounter) {
  const available = c.places - c.blocked;
  return {
    places: c.places,
    blocked: c.blocked,
    available,
    booked: c.booked,
    free: available - c.booked,
    rate: available ? Math.round((c.booked * 1000) / available) / 10 : null,
  };
}

function occAdd(target: OccCounter, places: number, blocked: number, booked: number) {
  target.places += places;
  target.blocked += blocked;
  target.booked += booked;
}

/** Ziua săptămânii în stil ISO: 1 = luni … 7 = duminică. */
const isoWeekday = (date: string) => weekdayOf(date) || 7;

function occupancyReport(query: URLSearchParams, facilityId: string | null) {
  const from = query.get("from");
  const to = query.get("to");
  if (!validDate(from) || !validDate(to)) fail(400, "VALIDATION_ERROR", "Parametrii from și to trebuie să fie date YYYY-MM-DD.");
  if (to < from) fail(400, "VALIDATION_ERROR", "Data `to` nu poate fi înaintea datei `from`.");
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    days.push(d);
    if (days.length > OCCUPANCY_MAX_DAYS) fail(400, "VALIDATION_ERROR", `Perioada poate avea cel mult ${OCCUPANCY_MAX_DAYS} de zile.`);
  }

  const overall = occCounter();
  const result = allFacilities()
    .filter((f) => !facilityId || f.id === facilityId)
    .map((facility) => {
      const opening = Number(facility.openingTime.slice(0, 2));
      const closing = Number(facility.closingTime.slice(0, 2));
      const capacity = facility.capacity;
      const total = occCounter();
      const byDay = new Map<string, OccCounter>();
      const byWeekday = new Map<number, OccCounter>();
      const byHour = new Map<number, OccCounter>();
      const heatmap = new Map<string, OccCounter>();

      for (const date of days) {
        const blockedHours = new Set<number>();
        for (const e of entriesFor(date)) {
          if (e.facilityId !== facility.id) continue;
          for (let h = e.from; h < e.to; h += 1) blockedHours.add(h);
        }
        const bookedAt = new Map<number, number>();
        for (const b of bookingsOn(date)) {
          if (b.facility.id !== facility.id || (b.status !== "confirmed" && b.status !== "completed")) continue;
          const hour = hourOf(b.startTime);
          bookedAt.set(hour, (bookedAt.get(hour) ?? 0) + 1);
        }
        const weekday = isoWeekday(date);
        const dayCounter = occCounter();
        byDay.set(date, dayCounter);
        for (let hour = opening; hour < closing; hour += 1) {
          const values: [number, number, number] = blockedHours.has(hour)
            ? [capacity, capacity, 0]
            : [capacity, 0, Math.min(capacity, bookedAt.get(hour) ?? 0)];
          if (!byWeekday.has(weekday)) byWeekday.set(weekday, occCounter());
          if (!byHour.has(hour)) byHour.set(hour, occCounter());
          const key = `${weekday}|${hour}`;
          if (!heatmap.has(key)) heatmap.set(key, occCounter());
          for (const c of [total, dayCounter, byWeekday.get(weekday)!, byHour.get(hour)!, heatmap.get(key)!]) occAdd(c, ...values);
        }
      }
      occAdd(overall, total.places, total.blocked, total.booked);

      const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
      // Celulele hărții, în ordinea zilelor și a orelor.
      const cells = [...heatmap.entries()]
        .map(([key, c]) => ({ key: key.split("|").map(Number), c }))
        .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1])
        .map(({ key: [weekday, hour], c }) => ({ weekday, label: OCCUPANCY_WEEKDAYS[weekday - 1], hour: clock(hour), ...occTotals(c) }));
      const ranked = cells.filter((c) => c.available > 0);
      return {
        facilityId: facility.id,
        name: facility.name,
        capacity,
        openingTime: facility.openingTime,
        closingTime: facility.closingTime,
        totals: occTotals(total),
        days: [...byDay.entries()].map(([date, c]) => ({ date, weekday: isoWeekday(date), ...occTotals(c) })),
        byWeekday: [...byWeekday.entries()].sort((a, b) => a[0] - b[0]).map(([w, c]) => ({ weekday: w, label: OCCUPANCY_WEEKDAYS[w - 1], ...occTotals(c) })),
        byHour: [...byHour.entries()].sort((a, b) => a[0] - b[0]).map(([h, c]) => ({ hour: clock(h), ...occTotals(c) })),
        heatmap: cells,
        // La egalitate rămâne ordinea din hartă (sortarea e stabilă), ca în backend.
        busiest: [...ranked].sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0)).slice(0, OCCUPANCY_RANKED),
        quietest: [...ranked].sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0)).slice(0, OCCUPANCY_RANKED),
      };
    });
  return { dateFrom: from, dateTo: to, overall: occTotals(overall), facilities: result };
}

/** Rezervarea în forma din API: statusul afișat, prețul și plata pe scurt (fără câmpurile interne). */
function bookingJson(b: MockBooking, now = Date.now()) {
  const { paymentStatus, price, ...rest } = b;
  // Câmpurile interne ale plății nu ajung în răspuns (ca în backend, unde plata e separată).
  const visible: Partial<typeof rest> = { ...rest };
  delete visible.paymentAttempts;
  delete visible.paymentFailure;
  delete visible.card;
  delete visible.refund;
  return {
    ...visible,
    status: shownStatus(b, now),
    price: lei(price),
    payment:
      price > 0
        ? {
            id: `pay-${b.id}`,
            status: paymentStatus,
            amount: lei(price),
            paidAt: paymentPaidAt(b),
            refundedAmount: b.refund ? lei(b.refund.amount) : null,
          }
        : null,
    paymentDueAt: b.status === "pending_payment" ? paymentExpiresAt() : null,
  };
}

/** Plata s-a făcut la 2 minute după crearea rezervării (doar dacă a fost încasată). */
function paymentPaidAt(b: MockBooking) {
  if (b.paymentStatus !== "succeeded" && b.paymentStatus !== "refunded") return null;
  return new Date(Date.parse(bookingCreatedAt(b)) + 2 * 60_000).toISOString();
}

/** Termenul de plată: 15 minute de acum (rezervarea demo „așteaptă plata” rămâne mereu valabilă). */
function paymentExpiresAt() {
  return new Date(Date.now() + 15 * 60_000).toISOString();
}

function refundJson(b: MockBooking, r: MockRefund) {
  return {
    id: `ref-${b.id}`,
    paymentId: `pay-${b.id}`,
    amount: lei(r.amount),
    initiatedBy: r.initiatedBy,
    reason: r.reason,
    status: "succeeded",
    createdAt: r.createdAt,
    completedAt: r.createdAt,
  };
}

/** Rezervarea plății `pay-<rezervare>` (ziua ei se creează la nevoie). */
function bookingForPayment(paymentId: string): MockBooking {
  const bookingId = paymentId.startsWith("pay-") ? paymentId.slice(4) : "";
  const day = /^b-(\d{4}-\d{2}-\d{2})-\d+$/.exec(bookingId)?.[1];
  if (day && validDate(day)) ensureDay(day);
  const booking = bookings.get(bookingId);
  if (!booking || booking.price <= 0) fail(404, "NOT_FOUND", "Plata nu există.");
  return booking;
}

/** Titularul plății, ca autor al intrărilor din istoric. */
const payer = (b: MockBooking) => ({ id: b.user.id, name: b.user.name, role: b.user.role });

/** GET /admin/payments/{paymentId} — plata, cu rambursările și istoricul din jurnal. */
function paymentDetails(paymentId: string) {
  const b = bookingForPayment(paymentId);
  const createdAt = bookingCreatedAt(b);
  const paidAt = paymentPaidAt(b);
  const receipt = paidAt ? `CH-${b.code.replace(/\D/g, "").slice(-6)}` : null;
  const amountText = `${b.price.toFixed(2).replace(".", ",")} lei · ${b.priceTier === "reduced" ? "preț redus" : "preț întreg"}`;
  const history: { id: string; occurredAt: string; type: string; title: string; description: string | null; actor: object | null; reference: string }[] = [
    { id: `${b.id}-p1`, occurredAt: createdAt, type: "booking_created", title: "Plată creată", description: amountText, actor: payer(b), reference: b.code },
  ];
  if (b.paymentFailure) {
    const at1 = new Date(Date.parse(createdAt) + 60_000).toISOString();
    history.push({ id: `${b.id}-p2`, occurredAt: at1, type: "payment_failed", title: "Plată refuzată", description: b.paymentFailure, actor: payer(b), reference: b.code });
  }
  if (paidAt) {
    history.push({ id: `${b.id}-p3`, occurredAt: paidAt, type: "payment_succeeded", title: "Plată încasată", description: receipt, actor: payer(b), reference: b.code });
  }
  if (b.refund) {
    const actor = b.refund.initiatedBy === "administrator" ? ADMIN_ACTOR : b.refund.initiatedBy === "user" ? payer(b) : null;
    history.push({ id: `${b.id}-p4`, occurredAt: b.refund.createdAt, type: "payment_refunded", title: "Plată rambursată", description: b.refund.reason, actor, reference: b.code });
  }
  history.sort((x, y) => x.occurredAt.localeCompare(y.occurredAt));
  return {
    id: `pay-${b.id}`,
    bookingId: b.id,
    bookingCode: b.code,
    facility: { id: b.facility.id, name: facilityName(b.facility.id) },
    slot: { startTime: b.startTime, endTime: b.endTime },
    user: b.user,
    priceTier: b.priceTier,
    amount: lei(b.price),
    status: b.paymentStatus,
    method: "card",
    card: paidAt ? b.card : null,
    failureCode: b.paymentFailure ? "card_declined" : null,
    failureMessage: b.paymentFailure,
    attempts: b.paymentAttempts,
    expiresAt: b.paymentStatus === "pending" ? paymentExpiresAt() : null,
    paidAt,
    refundedAmount: b.refund ? lei(b.refund.amount) : null,
    refunds: b.refund ? [refundJson(b, b.refund)] : [],
    receiptNumber: receipt,
    createdAt,
    history,
  };
}

/** Stările plății acceptate de filtrul listei. */
const PAYMENT_STATES: readonly PaymentState[] = ["pending", "succeeded", "failed", "expired", "cancelled", "refunded"];

/**
 * Plățile create în perioadă (ca pe server: `from` / `to` = ziua creării), cu starea,
 * facilitatea și căutarea după nume, cod de rezervare sau chitanță. Plata se creează odată
 * cu rezervarea (cu câteva zile înainte de interval), deci parcurgem și zilele următoare.
 */
function paymentsIn(query: URLSearchParams, facilityId: string | null) {
  const today = new Date().toISOString().slice(0, 10);
  const from = query.get("from") ?? addDays(today, -30);
  const to = query.get("to") ?? today;
  if (!validDate(from) || !validDate(to)) fail(400, "VALIDATION_ERROR", "Datele from și to au forma YYYY-MM-DD.");
  if (to < from) fail(400, "VALIDATION_ERROR", "Data `to` nu poate fi înaintea datei `from`.");
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > 366) fail(400, "VALIDATION_ERROR", "Perioada poate avea cel mult 366 de zile.");
  const rawStatus = query.get("status");
  const status = rawStatus ? PAYMENT_STATES.find((st) => st === rawStatus) : null;
  if (rawStatus && !status) fail(400, "VALIDATION_ERROR", "Stare necunoscută.");
  const q = (query.get("q") ?? "").trim().toLowerCase();
  if (q.length > 100) fail(400, "VALIDATION_ERROR", "Textul căutat este prea lung.");

  const items: ReturnType<typeof paymentDetails>[] = [];
  // Rezervările de până la 31 de zile după perioadă pot avea plata creată în perioadă.
  // (mock-ul generează rezervări doar până la 14 zile de azi, deci nu căutăm mai departe).
  const horizon = addDays(today, 14);
  const lastDay = [addDays(to, 31), horizon].sort()[0] > to ? [addDays(to, 31), horizon].sort()[0] : to;
  for (let d = from; d <= lastDay; d = addDays(d, 1)) {
    for (const b of bookingsOn(d)) {
      if (b.price <= 0) continue;
      if (facilityId && b.facility.id !== facilityId) continue;
      const created = bookingCreatedAt(b).slice(0, 10);
      if (created < from || created > to) continue;
      const payment = paymentDetails(`pay-${b.id}`);
      if (status && payment.status !== status) continue;
      if (q && ![b.user.name, b.code, payment.receiptNumber ?? ""].some((t) => t.toLowerCase().includes(q))) continue;
      items.push(payment);
    }
  }
  items.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  return items;
}

/** GET /admin/payments — o pagină de plăți, cu totalurile (încasat, rambursat, net) pentru filtre. */
function listPayments(query: URLSearchParams, facilityId: string | null) {
  const page = Number(query.get("page") ?? 1);
  const pageSize = Number(query.get("pageSize") ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    fail(400, "VALIDATION_ERROR", "Paginare invalidă.");
  }
  const all = paymentsIn(query, facilityId);
  const collected = all.filter((p) => p.paidAt).reduce((t, p) => t + p.amount.amount, 0);
  const refunded = all.reduce((t, p) => t + (p.refundedAmount?.amount ?? 0), 0);
  const withoutHistory = all.slice((page - 1) * pageSize, page * pageSize).map(({ history, ...payment }) => {
    void history;
    return payment;
  });
  return {
    items: withoutHistory,
    totals: { collected: lei(collected), refunded: lei(refunded), net: lei(collected - refunded) },
    page,
    pageSize,
    totalItems: all.length,
    totalPages: Math.max(1, Math.ceil(all.length / pageSize)),
  };
}

/** GET /admin/payments/export — plățile perioadei ca CSV (ca pe server; `pdf` / `xlsx` → 400). */
function exportPayments(query: URLSearchParams, facilityId: string | null) {
  const format = query.get("format");
  if (format !== "csv" && format !== "pdf" && format !== "xlsx") fail(400, "VALIDATION_ERROR", "Format necunoscut.");
  if (!query.get("from") || !query.get("to")) fail(400, "VALIDATION_ERROR", "Parametrii from și to sunt obligatorii.");
  // Fișierele PDF și XLSX le generează backend-ul real; mock-ul produce doar CSV.
  if (format !== "csv") fail(400, "VALIDATION_ERROR", "Fără backend se poate descărca doar CSV; PDF și XLSX vin de la server.");
  const filtered = new URLSearchParams(query);
  filtered.delete("q");
  const all = paymentsIn(filtered, facilityId);
  const row = (cells: unknown[]) => cells.map(csvCell).join(";");
  const amount = (value: number) => value.toFixed(2).replace(".", ",");
  const collected = all.filter((p) => p.paidAt).reduce((t, p) => t + p.amount.amount, 0);
  const refunded = all.reduce((t, p) => t + (p.refundedAmount?.amount ?? 0), 0);
  const lines = [
    row(["Creată", "Rezervare", "Titular", "Facilitate", "Interval", "Tarif", "Sumă (lei)", "Stare", "Încasată", "Rambursat (lei)", "Chitanță"]),
    ...all.map((p) =>
      row([
        p.createdAt,
        p.bookingCode,
        p.user.name,
        p.facility.name,
        `${p.slot.startTime} – ${p.slot.endTime}`,
        p.priceTier === "reduced" ? "preț redus" : "preț întreg",
        amount(p.amount.amount),
        p.status,
        p.paidAt ?? "",
        p.refundedAmount ? amount(p.refundedAmount.amount) : "",
        p.receiptNumber ?? "",
      ]),
    ),
    "",
    row(["Încasat", amount(collected)]),
    row(["Rambursat", amount(refunded)]),
    row(["Net", amount(collected - refunded)]),
  ];
  return {
    content: `\uFEFF${lines.join("\r\n")}`,
    filename: `plati-${query.get("from")}-${query.get("to")}.csv`,
    type: "text/csv;charset=utf-8",
  };
}

/** POST /admin/payments/{paymentId}/refund — rambursare integrală, fără anularea rezervării. */
function refundPayment(paymentId: string, raw: unknown) {
  const b = bookingForPayment(paymentId);
  if (!isObject(raw)) fail(400, "VALIDATION_ERROR", "Corpul cererii lipsește.");
  const unknownField = Object.keys(raw).find((key) => key !== "reason");
  if (unknownField) fail(400, "VALIDATION_ERROR", `Câmpul „${unknownField}” nu este permis.`);
  const reason = textField(raw, "reason", 3, 300, "Motivul");
  if (b.paymentStatus !== "succeeded") {
    fail(409, "PAYMENT_NOT_REFUNDABLE", "Plata nu este încasată sau a fost deja rambursată.");
  }
  settlePayment(b, "administrator", reason);
  // Răspunsul este `Payment` (fără istoric).
  const { history, ...payment } = paymentDetails(paymentId);
  void history;
  return payment;
}

// ---------------------------------------------------------------------------
// Sesizările utilizatorilor (KAN-109): GET /admin/facility-reports[/{id}],
// PATCH /admin/facility-reports/{id} și fotografia GET /facility-reports/{id}/photo.
// Aceleași stări, tranziții și coduri de eroare ca `app/services/facility_report_service.py`.
// ---------------------------------------------------------------------------

type ReportState = "new" | "in_progress" | "resolved";
const REPORT_TRANSITIONS: Record<ReportState, ReportState[]> = {
  new: ["in_progress", "resolved"],
  in_progress: ["resolved"],
  resolved: ["in_progress"],
};
const REPORT_LABEL: Record<ReportState, string> = { new: "Nouă", in_progress: "În lucru", resolved: "Rezolvată" };

type MockReport = {
  id: string;
  number: number;
  facilityId: string;
  bookingId: string | null;
  description: string;
  status: ReportState;
  hasPhoto: boolean;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  reporterId: string;
};

/** Fotografia de test (PNG mic, desenat pentru mock): o bancă ruptă și o baltă pe gresie. */
const REPORT_PHOTO_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAUAAAADICAMAAACu2siZAAAASFBMVEXo6uTk5uHb3tnW2tbU2NTS1tLR19TQ1dDP1dLP08/VzMDJ0M/FysXEyMTKxLnBx8KuvMGhtL6Wr76ag26WaUaAYktaWlpuUDZmqc7/AAAGKElEQVR42u2d0XaqMBBFI1KVAgaltv//pzfetpalhcyBTBLs2c+zYNicaRCzrDGEEEIIIYQQQgghhBBCCCGEEEIIIYQQQgghhBBCCCGEEEIIIYQQQgghhBBCCCGEEEIIIYQQQgghhBBCCCGEZEFRvipxPFZFxHOWRRqBZa/GpT8WEc9ZphH42r8pcfn46KsRgQqn61+fTeDbx8fl9wgWx54Cs4vgEwqMG8FnFBg1gs8oMGoEn1JgzAg+pcCYEXxOgZdRgyUFLhvi4BHMRuDlG+UhnhvBsf5SCbz/XHp5/+YS5BPq22gEX+d9wB7tr8zibcxx0OAxyDuZy+g6Us463Fh/qd7G3NH0twb7JsgNcgZHHmWy6C97gabqxyJIgQki+AcFho3gXxTonvj6ngKXGKxGvx2hQPZHgRTIBimQ/VEgBbLBpP1tZFWbDQX+ii0kBjdF5a2DGtwI7kjgOpX+nMB6I6CoG29dO2iw9R6wcndEcuJwdSr9OYH7beFlu2/9dXbQoPUesGnKQnJiWV3x0jQvAfuTHO+zQWNftn5eGtt467pBg533gG1Vik4sqyur1tsg0p9LTLvfSjDbUtKetf7rABqUXC90HRLRWgJDBRBpMGSwxNebTqAsgEiDIYOVv8DSrSCSHMgbDD7BogMmE+gGuN2XIQUGDZb4gKkECgcYaFAcwLBJTSVQtoIgDYoDGDapiQSKAyhvUNxc2MI0AqUriKuUNhh+gmWFiEDxqb0CpSuIqzwJGww/wbJCjU9KXoHyAS6r07uoQfnNDTzqiEDxqX0CxSuIqxQKFN/c0KZTCEQC2HaDHYs2QG+hTVtZf0EFIgFsG9t9Y+uYEyw0Xbv+Tidff0EFQgGUm04zwToPUJMC5Y8wGlrkC6H4ajXuidnuR6laa+tqL+EaVVlhG/yQSU/u3ki3o9grrQhxpcIhk57cTghMeq1rqbTjI1zV4Wfo+SonFhH5I4z8b7O8UmNpVak0yx9hgPVSXrmam2KWP8KoXIHGTYkqUP4WRiVWKteqcnqzeICBthKrVsmqWbqC6FhJPJeLBaYOYOq5XCxQJYA6VlTOv1SgTgBXZGWhQOARBrnUFVlZKBB4hNEJ4JpKzaIBVgrgmkrNohUEuFNrGkuk1MQKoM4AZSgQWUGQK9UZoAwFAiuIUgCR9tOH1SwYYKUAIu2PHnZ3qB9w3/B8ctjpCQRWEC0pC1I10Oa+Ah6lu1WNqJwvUCuA6mH9Uvej7TzFncoHjfMFagVQM6yf7jq/tlGV3b3F2QJzCCBSe7C2+XJ3XsK9xbkCkUcYtQCKa13ymtNidw8Wrw7nCkQeYZCTKNRe57YL5m5o8eqwnicQGeCkE6xl7+awcSJmCERWkIQT7PTp2btNc+N9WHwQmEUAvRP8X99ZHzfKIoWDrR3XzVjCnQ/IRies1repooqj70thBe3OAjZjIft0sNrpYmuj6ftU6G38Z3eWDXeZev60//b9sp5Y6e4sNzqtfM5qpBj4yzBZ7B77zrE5NbVsdxa0gkDLKrSETBXv6vj+nMF6J1qFoUcYyAkie7L40J1T0B0kAvUCCH0KmSpOE0BvBA3+ITjcUELFiQLoi6DBPwSHG0qoOFEArxH0CsQGWC+Ak+Oes0BoBVEM4KTtjEdYMYDYEjJpO+NFRDGAIW1n+xijGcCQtnN9kMYeYTQD6Dt0CoM+f04g9gijGED/38td3UV+mdD5/DmB0ACHVgLeG/c2NerrLME7VbOFVhAsgApx3UV9obqTvJFWDKBGXLN7pW9zCaB43qN8qSTU919gJgEEdH99pa73lZz7VYqdsG1j00dqjm639DVqX6y79+3ixt2v+GYQKVy3q64PIbbF/La1A2lF9CO084xE0D3YmBVycxEmMBMj2MGH1xh+e5uSwGhG5vQSdIOlksC4Rmb1EmiLr45A8BIT5/Vuk/ltf7lok7mOQPASVfOaUbnJI4DrLTd5BHC95UbnJq53JNFyo3MTdWdshQLRK9SdsRUK1A0geoU5BXbqBxjn7vEDN/Xmd3igfPIHGOfuMoXLV3x4KxKo3PCafVvRCIMjoF0PbTBWbkf4L4Gwv9na9cprtsIqbO0W4i/V/wMHwLO6eYgsLQAAAABJRU5ErkJggg==";

const reports = new Map<string, MockReport>();

/** Intrările de jurnal ale sesizărilor (`report_status_changed`), cele inițiale și cele din PATCH. */
const reportLog: { id: string; occurredAt: string; type: string; title: string; description: string; actor: typeof ADMIN_ACTOR; facilityId: string; reference: string; result: string }[] = [];

/** Adaugă în jurnal schimbarea unei sesizări (ca `audit.record` din backend). */
function logReport(r: MockReport, previous: ReportState, when: string) {
  const short = r.description.length > 60 ? `${r.description.slice(0, 59)}…` : r.description;
  reportLog.push({
    id: `log-rep-${r.number}-${reportLog.length + 1}`,
    occurredAt: when,
    type: "report_status_changed",
    title: "Sesizare actualizată",
    description: `SES-${r.number} · ${facilityName(r.facilityId)} · „${short}”`,
    actor: ADMIN_ACTOR,
    facilityId: r.facilityId,
    reference: `SES-${r.number}`,
    result: previous !== r.status ? `${REPORT_LABEL[previous]} → ${REPORT_LABEL[r.status]}` : "Răspuns actualizat",
  });
}

/** Sesizările inițiale, cu date din ultimele zile (create la prima cerere). */
function seedReports() {
  if (reports.size > 0) return;
  const now = Date.now();
  const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  const rows: [number, string, string, ReportState, boolean, string | null, number, string][] = [
    [12, FITNESS, "Banda de alergare din colțul sălii se oprește singură după câteva minute de folosire.", "new", false, null, 3, "u-1"],
    [11, BAZIN, "Pe culoarul 2 lipsește o plută de delimitare, iar apa e mai rece decât de obicei.", "new", false, null, 9, "u-6"],
    [10, SALA, "Banca de lângă vestiare are o scândură ruptă și există o baltă de apă pe gresie, se poate aluneca ușor.", "new", true, null, 20, "u-4"],
    [9, TEREN, "Unul dintre reflectoarele nocturne nu se aprinde; jumătate de teren rămâne în întuneric după ora 19.", "in_progress", true, "Am anunțat echipa tehnică; reflectorul va fi înlocuit până vineri.", 46, "u-5"],
    [8, FITNESS, "Dușul din vestiarul de băieți curge doar cu apă rece.", "in_progress", false, "Instalatorul verifică boilerul mâine dimineață.", 70, "u-3"],
    [7, BAZIN, "Ușa de la dulapul 14 din vestiar nu se mai închide.", "resolved", false, "Am schimbat încuietoarea. Mulțumim pentru semnalare!", 120, "u-8"],
    [6, SALA, "Coșul de baschet din partea de est are plasa ruptă.", "resolved", false, "Plasa a fost înlocuită.", 160, "u-2"],
  ];
  for (const [number, facilityId, description, status, hasPhoto, adminNote, hoursAgo, reporterId] of rows) {
    const createdAt = ago(hoursAgo);
    const updatedAt = status === "new" ? createdAt : ago(Math.max(1, hoursAgo - 4));
    reports.set(`rep-${number}`, {
      id: `rep-${number}`,
      number,
      facilityId,
      bookingId: null,
      description,
      status,
      hasPhoto,
      adminNote,
      createdAt,
      updatedAt,
      resolvedAt: status === "resolved" ? updatedAt : null,
      reporterId,
    });
    if (status !== "new") logReport(reports.get(`rep-${number}`)!, "new", updatedAt);
  }
}

/** Sesizarea în forma din API (`AdminFacilityReport`). */
function reportJson(r: MockReport) {
  const user = USERS.find((u) => u.id === r.reporterId);
  return {
    id: r.id,
    code: `SES-${r.number}`,
    facilityId: r.facilityId,
    facilityName: facilityName(r.facilityId),
    bookingId: r.bookingId,
    description: r.description,
    status: r.status,
    hasPhoto: r.hasPhoto,
    adminNote: r.adminNote,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    resolvedAt: r.resolvedAt,
    reporter: user ? { id: user.id, name: user.name, email: user.email, role: user.role } : null,
    resolvedBy: r.status === "resolved" ? "4" : null,
  };
}

function findReport(id: string): MockReport {
  seedReports();
  const report = reports.get(id);
  if (!report) fail(404, "NOT_FOUND", `Sesizarea ${id} nu există.`);
  return report;
}

/** GET /admin/facility-reports — cele mai noi primele, cu totalurile pe stări (aceleași filtre, fără stare). */
function listReports(query: URLSearchParams, facilityId: string | null) {
  seedReports();
  const status = query.get("status");
  if (status !== null && !(status in REPORT_TRANSITIONS)) fail(400, "VALIDATION_ERROR", "Stare necunoscută.");
  const page = Number(query.get("page") ?? 1);
  const pageSize = Number(query.get("pageSize") ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    fail(400, "VALIDATION_ERROR", "Paginare invalidă.");
  }
  const byFacility = [...reports.values()]
    .filter((r) => !facilityId || r.facilityId === facilityId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const items = byFacility.filter((r) => !status || r.status === status);
  const totals = { new: 0, in_progress: 0, resolved: 0 };
  for (const r of byFacility) totals[r.status] += 1;
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize).map(reportJson),
    totals,
    page,
    pageSize,
    totalItems: items.length,
    totalPages: Math.ceil(items.length / pageSize),
  };
}

/** PATCH /admin/facility-reports/{id} — starea și / sau răspunsul (cel puțin unul). */
function updateReport(id: string, raw: unknown) {
  const report = findReport(id);
  if (!isObject(raw)) fail(400, "VALIDATION_ERROR", "Corpul cererii lipsește.");
  const unknownField = Object.keys(raw).find((key) => key !== "status" && key !== "adminNote");
  if (unknownField) fail(400, "VALIDATION_ERROR", `Câmpul „${unknownField}” nu este permis.`);
  const status = raw.status ?? null;
  if (status !== null && (typeof status !== "string" || !(status in REPORT_TRANSITIONS))) {
    fail(400, "VALIDATION_ERROR", "Stare necunoscută.");
  }
  const note = raw.adminNote ?? null;
  if (note !== null && (typeof note !== "string" || note.trim().length > 500)) {
    fail(400, "VALIDATION_ERROR", "Răspunsul are cel mult 500 de caractere.");
  }
  if (status === null && note === null) fail(400, "VALIDATION_ERROR", "Trimite `status` și / sau `adminNote`.");
  const previous = report.status;
  const next = (status ?? previous) as ReportState;
  if (next !== previous && !REPORT_TRANSITIONS[previous].includes(next)) {
    fail(409, "INVALID_STATUS_TRANSITION", `O sesizare „${REPORT_LABEL[previous]}” nu poate deveni „${REPORT_LABEL[next]}”.`);
  }
  if (next === previous && note === null) fail(409, "REPORT_STATUS_UNCHANGED", `Sesizarea este deja „${REPORT_LABEL[previous]}”.`);
  const now = new Date().toISOString();
  if (note !== null) report.adminNote = (note as string).trim() || null;
  if (next !== previous) {
    report.status = next;
    report.resolvedAt = next === "resolved" ? now : null;
  }
  report.updatedAt = now;
  logReport(report, previous, now);
  return reportJson(report);
}

/** GET /facility-reports/{id}/photo — fotografia (octeții imaginii PNG de test). */
function reportPhoto(id: string) {
  const report = findReport(id);
  if (!report.hasPhoto) fail(404, "PHOTO_NOT_FOUND", "Sesizarea nu are fotografie.");
  const binary = atob(REPORT_PHOTO_BASE64);
  const content = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) content[i] = binary.charCodeAt(i);
  return { content, type: "image/png", filename: `sesizare-${report.number}.png` };
}

// ---------------------------------------------------------------------------
// Preferințele administratorului (KAN-83): GET / PUT /admin/me/preferences.
// ---------------------------------------------------------------------------

// Doar notificările în aplicație: opțiunile pe e-mail au fost scoase și din backend (migrarea 0005).
const PREFERENCE_KEYS = ["inAppNotifications"] as const;
const PREFERENCE_LABEL: Record<(typeof PREFERENCE_KEYS)[number], string> = {
  inAppNotifications: "Notificări în platformă",
};
/** Până la prima salvare: `true` (ca în backend). */
const preferences = { inAppNotifications: true };

/** PUT /admin/me/preferences — doar `true` / `false`; câmpurile necunoscute → 400; o schimbare intră în jurnal. */
function savePreferences(raw: unknown) {
  if (!isObject(raw)) fail(400, "VALIDATION_ERROR", "Corpul cererii lipsește.");
  const unknownField = Object.keys(raw).find((key) => !(PREFERENCE_KEYS as readonly string[]).includes(key));
  if (unknownField) fail(400, "VALIDATION_ERROR", `Câmpul „${unknownField}” nu este permis.`);
  for (const key of PREFERENCE_KEYS) {
    if (typeof raw[key] !== "boolean") fail(400, "VALIDATION_ERROR", `„${key}” trebuie să fie true sau false.`);
  }
  const changed = PREFERENCE_KEYS.filter((key) => preferences[key] !== raw[key]);
  for (const key of changed) preferences[key] = raw[key] as boolean;
  if (changed.length > 0) {
    accessChanges.push({
      id: `log-pref-${accessChanges.length + 1}`,
      occurredAt: new Date().toISOString(),
      type: "preferences_updated",
      title: "Preferințe actualizate",
      description: changed.map((key) => `${PREFERENCE_LABEL[key]}: ${preferences[key] ? "activ" : "oprit"}`).join("; "),
      actor: ADMIN_ACTOR,
      facilityId: null,
      reference: "U-4",
      result: "Salvate",
    });
  }
  return { ...preferences };
}

// ---------------------------------------------------------------------------
// Clopoțelul administratorului: GET /notifications, GET /notifications/unread-count,
// PATCH /notifications/{id}, POST /notifications/read-all (doar cu tokenul de
// administrator; utilizatorii au mock-ul lor). Ca în backend: o sesizare nouă și o
// alertă nelivrată, fiecare cu butonul spre pagina din administrare.
// ---------------------------------------------------------------------------

type MockAdminNotification = {
  id: string;
  category: "facility_report_new" | "delivery_failed";
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
};

const ADMIN_NOTIFICATION_LINKS = {
  facility_report_new: { label: "Vezi sesizările", href: "/admin/sesizari?stare=noi" },
  delivery_failed: { label: "Vezi jurnalul", href: "/admin/jurnal" },
};

const adminNotifications: MockAdminNotification[] = [];
let adminNotificationCounter = 0;

/** Adaugă o notificare în clopoțel, doar dacă administratorul nu a oprit „Notificări în platformă”. */
function notifyAdmin(category: MockAdminNotification["category"], title: string, body: string, createdAt = new Date().toISOString()) {
  if (!preferences.inAppNotifications) return;
  adminNotificationCounter += 1;
  adminNotifications.push({ id: `n-${adminNotificationCounter}`, category, title, body, readAt: null, createdAt });
}

/** Notificările inițiale: sesizările noi și alerta care nu a putut fi livrată (create o singură dată). */
let adminNotificationsSeeded = false;
function seedAdminNotifications() {
  if (adminNotificationsSeeded) return;
  adminNotificationsSeeded = true;
  seedReports();
  for (const r of [...reports.values()].filter((x) => x.status === "new").sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const author = USERS.find((u) => u.id === r.reporterId)?.name ?? "Utilizator";
    const short = r.description.length > 120 ? `${r.description.slice(0, 119)}…` : r.description;
    notifyAdmin("facility_report_new", `Sesizare nouă: ${facilityName(r.facilityId)}`, `SES-${r.number} · ${author}: „${short}”`, r.createdAt);
  }
  notifyAdmin(
    "delivery_failed",
    "Notificare nelivrată: USV-1213-042 · E-mail",
    "Andrei Munteanu · 5 încercări · Serverul de e-mail nu a răspuns la timp. Poți reîncerca din Jurnal și notificări.",
    new Date(Date.now() - 50 * 60_000).toISOString(),
  );
  // Cea mai veche sesizare nouă a fost deja văzută.
  if (adminNotifications[0]) adminNotifications[0].readAt = adminNotifications[0].createdAt;
}

function adminNotificationJson(n: MockAdminNotification) {
  const link = ADMIN_NOTIFICATION_LINKS[n.category];
  return {
    id: n.id,
    category: n.category,
    priority: "normal",
    title: n.title,
    body: n.body,
    read: n.readAt !== null,
    readAt: n.readAt,
    createdAt: n.createdAt,
    deliveredVia: ["in_app"],
    related: { bookingId: null, facilityId: null, waitlistEntryId: null, incidentId: null },
    action: { type: "open_admin_page", label: link.label, href: link.href },
    offer: null,
  };
}

const unreadAdminNotifications = () => adminNotifications.filter((n) => n.readAt === null).length;

/** Rutele /notifications pentru administrator. */
function adminNotificationsRoute(route: string, method: HttpMethod, query: URLSearchParams, body: unknown) {
  seedAdminNotifications();
  if (route === "/notifications" && method === "GET") {
    const page = Number(query.get("page") ?? 1);
    const pageSize = Number(query.get("pageSize") ?? 20);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      fail(400, "VALIDATION_ERROR", "Paginare invalidă.");
    }
    const sorted = [...adminNotifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const start = (page - 1) * pageSize;
    return {
      page,
      pageSize,
      totalItems: sorted.length,
      totalPages: Math.ceil(sorted.length / pageSize),
      unreadCount: unreadAdminNotifications(),
      items: sorted.slice(start, start + pageSize).map(adminNotificationJson),
    };
  }
  if (route === "/notifications/unread-count" && method === "GET") return { unreadCount: unreadAdminNotifications() };
  if (route === "/notifications/read-all" && method === "POST") {
    const now = new Date().toISOString();
    for (const n of adminNotifications) n.readAt ??= now;
    return undefined;
  }
  const one = /^\/notifications\/([A-Za-z0-9_-]{1,64})$/.exec(route);
  if (one) {
    const n = adminNotifications.find((x) => x.id === one[1]);
    if (!n) fail(404, "NOT_FOUND", "Notificarea nu există.");
    if (method === "GET") return adminNotificationJson(n);
    if (method === "PATCH") {
      if (!isObject(body) || typeof body.read !== "boolean") fail(400, "VALIDATION_ERROR", "Trimite { read: true | false }.");
      n.readAt = body.read ? (n.readAt ?? new Date().toISOString()) : null;
      return adminNotificationJson(n);
    }
  }
  fail(404, "NOT_FOUND", "Resursa nu există.");
}

export function adminMockHandler(path: string, method: HttpMethod, token: string | null | undefined, body?: unknown) {
  requireAdmin(token);

  const [route, queryString = ""] = path.split("?");
  const query = new URLSearchParams(queryString);
  const facilityId = query.get("facilityId");
  if (facilityId && !knownFacility(facilityId)) {
    fail(400, "VALIDATION_ERROR", "Facilitate necunoscută.");
  }

  if (route === "/admin/schedule" && method === "GET") {
    const date = query.get("date");
    if (!validDate(date)) fail(400, "VALIDATION_ERROR", "Parametrul date trebuie să fie o dată YYYY-MM-DD.");
    return scheduleFor(date, facilityId);
  }

  // /admin/bookings/{bookingId}: detaliile unei rezervări (id-ul trebuie să aibă forma permisă).
  const bookingRoute = /^\/admin\/bookings\/([A-Za-z0-9_-]{1,64})(\/cancel)?$/.exec(route);
  if (bookingRoute && bookingRoute[1] !== "export") {
    if (!bookingRoute[2] && method === "GET") return bookingDetails(bookingRoute[1]);
    if (bookingRoute[2] && method === "POST") return cancelBookingAsAdmin(bookingRoute[1], body);
  }

  if (route === "/admin/bookings" && method === "GET") return listBookings(query, facilityId);
  if (route === "/admin/bookings/export" && method === "GET") return exportBookings(query, facilityId);
  if (route === "/admin/waitlist" && method === "GET") return listWaitlist(query, facilityId);
  if (route === "/admin/reports/summary" && method === "GET") return reportSummary(query, facilityId);
  if (route === "/admin/reports/export" && method === "GET") return exportReport(query, facilityId);
  if (route === "/admin/reports/occupancy" && method === "GET") return occupancyReport(query, facilityId);
  if (route === "/admin/reports/monthly" && method === "GET") return monthlyHistory();
  if (route === "/admin/reports/monthly/send-now" && method === "POST") return sendMonthlyNow(query);
  if (route === "/admin/users" && method === "GET") return listUsers(query);

  if (route.startsWith("/notifications")) return adminNotificationsRoute(route, method, query, body);
  if (route === "/admin/me/preferences" && method === "GET") return { ...preferences };
  if (route === "/admin/me/preferences" && method === "PUT") return savePreferences(body);

  // Sesizările: lista, una anume (GET / PATCH) și fotografia (ruta e comună cu autorul).
  if (route === "/admin/facility-reports" && method === "GET") return listReports(query, facilityId);
  const reportRoute = /^\/admin\/facility-reports\/([A-Za-z0-9_-]{1,64})$/.exec(route);
  if (reportRoute && method === "GET") return reportJson(findReport(reportRoute[1]));
  if (reportRoute && method === "PATCH") return updateReport(reportRoute[1], body);
  const photoRoute = /^\/facility-reports\/([A-Za-z0-9_-]{1,64})\/photo$/.exec(route);
  if (photoRoute && method === "GET") return reportPhoto(photoRoute[1]);

  // Lista și exportul plăților (înaintea rutei cu id, ca „export” să nu fie luat drept id).
  if (route === "/admin/payments" && method === "GET") return listPayments(query, facilityId);
  if (route === "/admin/payments/export" && method === "GET") return exportPayments(query, facilityId);
  // /admin/payments/{paymentId}[/refund]: id-ul trebuie să aibă forma permisă.
  const paymentRoute = /^\/admin\/payments\/([A-Za-z0-9_-]{1,64})(\/refund)?$/.exec(route);
  if (paymentRoute) {
    if (!paymentRoute[2] && method === "GET") return paymentDetails(paymentRoute[1]);
    if (paymentRoute[2] && method === "POST") return refundPayment(paymentRoute[1], body);
  }
  if (route === "/admin/users/export" && method === "GET") return exportUsers(query);

  if (route === "/admin/audit-log" && method === "GET") return auditLog(query, facilityId);
  if (route === "/admin/audit-log/export" && method === "GET") return exportAuditLog(query);
  if (route === "/admin/notification-deliveries" && method === "GET") return listDeliveries(query);
  const deliveryRoute = /^\/admin\/notification-deliveries\/([A-Za-z0-9_-]{1,64})(\/retry)?$/.exec(route);
  if (deliveryRoute) {
    if (!deliveryRoute[2] && method === "GET") return findDelivery(deliveryRoute[1]);
    if (deliveryRoute[2] && method === "POST") return retryDelivery(deliveryRoute[1]);
  }

  // /admin/users/{userId}[/bookings]: id-ul trebuie să aibă forma permisă.
  const userRoute = /^\/admin\/users\/([A-Za-z0-9_-]{1,64})(\/bookings)?$/.exec(route);
  if (userRoute && userRoute[1] !== "export" && method === "GET") {
    return userRoute[2] ? userBookings(userRoute[1], query) : userProfile(userRoute[1]);
  }
  const accessRoute = /^\/admin\/users\/([A-Za-z0-9_-]{1,64})\/access$/.exec(route);
  if (accessRoute && method === "PATCH") return updateUserAccess(accessRoute[1], body);

  if (route === "/admin/activities/import/preview" && method === "POST") return previewImport(body);
  if (route === "/admin/activities/import" && method === "POST") {
    return importSchedule(body, query.get("resolveConflicts") === "true");
  }
  if (route === "/admin/activities/preview" && method === "POST") return previewActivity(body);
  if (route === "/admin/activities" && method === "POST") return createActivity(body);

  if (route === "/admin/incidents" && method === "GET") return listIncidents(query);
  if (route === "/admin/incidents/preview" && method === "POST") return previewIncident(body);
  if (route === "/admin/incidents" && method === "POST") return createIncident(body);

  // /admin/incidents/{incidentId}[/log | /reopen]: id-ul trebuie să aibă forma permisă.
  const incidentRoute = /^\/admin\/incidents\/([A-Za-z0-9_-]{1,64})(\/log|\/reopen)?$/.exec(route);
  if (incidentRoute && incidentRoute[1] !== "preview") {
    const id = incidentRoute[1];
    if (!incidentRoute[2] && method === "GET") return incidentJson(findIncident(id));
    if (incidentRoute[2] === "/log" && method === "GET") return incidentLog(findIncident(id));
    if (incidentRoute[2] === "/reopen" && method === "POST") return reopenIncident(id, body);
  }

  // /admin/facilities[/{facilityId}]: id-ul trebuie să aibă forma permisă (fără „/”, „..” etc.).
  if (route === "/admin/facilities" && method === "POST") return createFacility(body);
  const facilityRoute = /^\/admin\/facilities\/([A-Za-z0-9_-]{1,64})$/.exec(route);
  if (facilityRoute) {
    if (method === "PUT") return updateFacility(facilityRoute[1], body);
    if (method === "DELETE") return removeFacility(facilityRoute[1]);
  }

  // /admin/activities/{activityId}: id-ul trebuie să aibă forma permisă (fără „/”, „..” etc.).
  const activityRoute = /^\/admin\/activities\/([A-Za-z0-9_-]{1,64})$/.exec(route);
  if (activityRoute) {
    const id = decodeURIComponent(activityRoute[1]);
    if (method === "GET") return activityJson(findActivity(id));
    if (method === "PUT") return updateActivity(id, body);
    if (method === "DELETE") return cancelActivity(id, query.get("scope"));
  }

  fail(404, "NOT_FOUND", "Resursa de administrare nu există.");
}
