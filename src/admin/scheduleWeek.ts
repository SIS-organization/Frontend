// Datele calendarului pe o săptămână din „Orar și incidente” (fără React, ca să
// poată fi testate separat). Calendarul afișat este același cu cel al
// utilizatorilor (`components/booking/TimeGrid`); aici se pregătesc celulele lui
// din datele de administrare: rezervările (cu numele persoanei), cursurile,
// evenimentele și blocările de mentenanță ale facilității alese.

import type { DayAvailability, SlotCell, SlotStatus } from "../api/facilities";
import type { AdminBooking, AdminSchedule, FacilityKind, ScheduleEntry } from "./api";
import { bucharestIso, shiftDate } from "./time";

/** Ce se află într-un interval al calendarului (pentru cardul de selecție). */
export type WeekCell = {
  slot: SlotCell;
  /** Rezervările din interval (la bazin pot fi mai multe, câte una pe culoar; la o
   * celulă unită, cele din toate orele ei). */
  bookings: AdminBooking[];
  /** Cursurile, evenimentele și blocările care acoperă intervalul. */
  entries: ScheduleEntry[];
  /**
   * Pe câte ore se întinde celula în calendar: orele consecutive ale aceleiași
   * activități / blocări (fără rezervări) se unesc într-o singură celulă.
   * 0 = ora face parte din celula unită de deasupra.
   */
  span: number;
  /** Sfârșitul celulei unite (al ultimei ore acoperite). */
  endTime: string;
};

export type ScheduleWeek = {
  /** Zilele, în forma primită de calendar (aceeași ca `/facilities/{id}/availability`). */
  days: DayAvailability[];
  /** Conținutul fiecărui interval, după `startTime`. */
  cells: Map<string, WeekCell>;
};

/** Ordinea în care contează blocările suprapuse (ca pe server: mentenanța întâi). */
const ENTRY_ORDER: Record<ScheduleEntry["blockType"], number> = { repair: 0, maintenance: 1, course: 2, event: 3 };

/** Starea pe care o afișează calendarul pentru o blocare USV. */
const ENTRY_STATUS: Record<ScheduleEntry["blockType"], SlotStatus> = {
  repair: "maintenance",
  maintenance: "maintenance",
  course: "university_course",
  event: "university_event",
};

/** Luni din săptămâna care conține data (YYYY-MM-DD). */
export function weekStart(date: string): string {
  const weekday = new Date(`${date}T12:00:00.000Z`).getUTCDay(); // 0 = duminică
  return shiftDate(date, -((weekday + 6) % 7));
}

/** Cele 7 zile ale săptămânii care începe luni (`monday`). */
export function weekDates(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => shiftDate(monday, i));
}

const overlaps = (start: string, end: string, item: { startTime: string; endTime: string }) =>
  Date.parse(item.startTime) < Date.parse(end) && Date.parse(item.endTime) > Date.parse(start);

/**
 * Celulele calendarului pentru o facilitate, pe zilele date. Starea fiecărui
 * interval urmează aceleași reguli ca serverul (`GET /facilities/{id}/availability`):
 *   trecut → închis (facilitate dezactivată) → blocare USV / mentenanță →
 *   ocupat (toate locurile luate) → liber.
 */
export function buildWeek(params: {
  dates: string[];
  facility: FacilityKind;
  /** Zilele în care facilitatea este închisă (dezactivată). */
  closedDays: ReadonlySet<string>;
  entries: ScheduleEntry[];
  bookings: AdminBooking[];
  now: number;
}): ScheduleWeek {
  const { dates, facility, closedDays, now } = params;
  const entries = params.entries
    .filter((e) => e.facilityId === facility.id)
    .sort((a, b) => ENTRY_ORDER[a.blockType] - ENTRY_ORDER[b.blockType]);
  const bookings = params.bookings.filter((b) => b.facilityId === facility.id);
  const cells = new Map<string, WeekCell>();

  const days = dates.map((date) => {
    const slots: SlotCell[] = [];
    const dayCells: WeekCell[] = [];
    for (let hour = facility.openingHour; hour < facility.closingHour; hour += 1) {
      const startTime = bucharestIso(date, hour);
      const endTime = bucharestIso(date, hour + 1);
      const inSlot = bookings.filter((b) => overlaps(startTime, endTime, b));
      const covering = entries.filter((e) => overlaps(startTime, endTime, e));

      let status: SlotStatus;
      if (Date.parse(startTime) < now) status = "past";
      else if (closedDays.has(date)) status = "closed";
      else if (covering.length > 0) status = ENTRY_STATUS[covering[0].blockType];
      else if (inSlot.length >= facility.capacity) status = "booked";
      else status = "free";

      const slot: SlotCell = {
        startTime,
        endTime,
        status,
        label: covering[0]?.title ?? null,
        bookable: status === "free",
      };
      slots.push(slot);
      const cell: WeekCell = { slot, bookings: inSlot, entries: covering, span: 1, endTime };
      cells.set(startTime, cell);
      dayCells.push(cell);
    }
    mergeRuns(dayCells);
    return {
      date,
      open: `${String(facility.openingHour).padStart(2, "0")}:00`,
      close: `${String(facility.closingHour).padStart(2, "0")}:00`,
      slots,
    };
  });
  return { days, cells };
}

/** Identitatea blocărilor dintr-o celulă (aceleași blocări = aceeași cheie). */
function entriesKey(cell: WeekCell): string {
  return cell.entries.map((e) => `${e.activityId ?? ""}|${e.incidentId ?? ""}|${e.startTime}|${e.endTime}|${e.title}`).join(";");
}

/**
 * Unește orele consecutive dintr-o zi care au exact aceleași blocări (aceeași
 * activitate USV sau aceeași închidere) și aceeași stare: prima oră primește
 * `span` = numărul de ore, celelalte `span` = 0. Rezervările rămase sub blocare
 * (ex. dinaintea ei) trec în celula unită, ca să apară în cardul de selecție.
 */
function mergeRuns(cells: WeekCell[]): void {
  let head: WeekCell | null = null;
  for (const cell of cells) {
    const mergeable = cell.entries.length > 0;
    if (
      head &&
      mergeable &&
      head.slot.status === cell.slot.status &&
      entriesKey(head) === entriesKey(cell) &&
      head.endTime === cell.slot.startTime
    ) {
      const merged = head;
      merged.span += 1;
      merged.endTime = cell.slot.endTime;
      merged.bookings = [...merged.bookings, ...cell.bookings.filter((b) => !merged.bookings.includes(b))];
      cell.span = 0;
      continue;
    }
    head = mergeable ? cell : null;
  }
}

/**
 * Calendarul unei facilități din orarele zilelor săptămânii (`GET /admin/schedule`
 * pentru fiecare zi) și rezervările săptămânii (`GET /admin/bookings`).
 */
export function weekFromSchedules(params: {
  dates: string[];
  facility: FacilityKind;
  schedules: AdminSchedule[];
  bookings: AdminBooking[];
  now: number;
}): ScheduleWeek {
  const { dates, facility, schedules, bookings, now } = params;
  // Zilele în care facilitatea este închisă (dezactivată).
  const closedDays = new Set(
    schedules
      .filter((s) => s.facilities.some((f) => f.facilityId === facility.id && f.status === "closed"))
      .map((s) => s.date),
  );
  // O blocare de mai multe zile apare în orarul fiecărei zile: o păstrăm o singură dată.
  const seen = new Set<string>();
  const entries = schedules
    .flatMap((s) => s.entries)
    .filter((e) => {
      const key = `${e.activityId ?? ""}|${e.incidentId ?? ""}|${e.startTime}|${e.endTime}|${e.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return buildWeek({ dates, facility, closedDays, entries, bookings, now });
}

/**
 * Textul din celulă: activitatea / blocarea, persoana care a rezervat sau, la o
 * facilitate cu mai multe locuri (bazinul), câte locuri sunt ocupate.
 * `null` = textul obișnuit al calendarului („Liber”, „Trecut”, „Închis”).
 */
export function cellText(cell: WeekCell | undefined, capacity: number): string | null {
  if (!cell) return null;
  if (cell.entries.length > 0) return cell.entries[0].title;
  if (cell.bookings.length === 0) return null;
  if (capacity > 1) return `${cell.bookings.length} / ${capacity} ocupate`;
  return cell.bookings[0].userName ?? "Rezervare";
}

/** Un interval se poate apăsa dacă are ceva de afișat (rezervări sau blocări). */
export function hasContent(cell: WeekCell | undefined): boolean {
  return Boolean(cell && (cell.bookings.length > 0 || cell.entries.length > 0));
}
