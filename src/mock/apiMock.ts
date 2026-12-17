import type { BookingResponse } from "../api/bookings";
import { ApiError } from "../api/client";
import { confirmPayment, getPayment, listPayments, priceNewBooking, priceQuote, refundForCancellation, seedPaidBooking } from "./paymentsMock";
import footballFieldImage from "../assets/facilities/football-field.jpg";
import fitnessRoomImage from "../assets/facilities/fitness-room.png";
import swimmingPoolImage from "../assets/facilities/swimming-pool.jpg";
import sportsHallImage from "../assets/facilities/sports-hall.jpg";
import type {
  Facility,
  FacilityAvailability,
  FacilityListResponse,
  SlotCell,
  SlotStatus,
} from "../api/facilities";
import {
  AMENITY_LABELS,
  SPORT_LABELS,
  allFacilities,
  facilityIds,
  shownDescription,
  storedFacility,
  type StoredFacility,
} from "./facilityStore";
import { randomId } from "../utils/randomId";

// Id-urile facilităților inițiale sunt definite în facilityStore.ts (sursa comună a mock-urilor);
// le exportăm și de aici, pentru codul care le importa deja din acest fișier.
export { facilityIds };

const timezone = "Europe/Bucharest";

const facilityImages: Record<number, string> = {
  1: footballFieldImage,
  2: fitnessRoomImage,
  3: swimmingPoolImage,
  4: sportsHallImage,
};

const mockBookings: BookingResponse[] = [];

function dateInBucharest(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function dateTimeInBucharest(date: string, hour: number) {
  const [year, month, day] = date.split("-").map(Number);
  const targetLocalTime = Date.UTC(year, month - 1, day, hour);
  let timestamp = targetLocalTime;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(timestamp));
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
    const representedLocalTime = Date.UTC(
      values.year,
      values.month - 1,
      values.day,
      values.hour,
      values.minute,
      values.second,
    );
    timestamp += targetLocalTime - representedLocalTime;
  }

  return new Date(timestamp).toISOString();
}

function validDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Facilitatea din „baza de date” a mock-ului (inclusiv cele adăugate din administrare). */
function findFacility(id: string): StoredFacility {
  const facility = storedFacility(id);
  if (!facility) throw new Error(`Facility not found: ${id}`);
  return facility;
}

/** „08:00” → 8 (programul are mereu ore fixe). */
const hourOf = (clock: string) => Number(clock.slice(0, 2));

/**
 * Numărul folosit pentru ocuparea „falsă, dar stabilă” a intervalelor: cel din data.ts
 * la facilitățile inițiale, poziția din listă la cele adăugate din administrare.
 */
function patternNumber(facility: StoredFacility) {
  return facility.number ?? allFacilities().indexOf(facility) + 1;
}

function slotsForDate(facilityId: string, date: string): SlotCell[] {
  const facility = findFacility(facilityId);
  const today = dateInBucharest();
  const nowParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const currentHour = Number(nowParts.find((part) => part.type === "hour")?.value ?? 0);
  const currentMinute = Number(nowParts.find((part) => part.type === "minute")?.value ?? 0);
  const capacity = facility.capacity;

  // Intervalele urmează programul facilității (modificabil din „Administrare · Facilități”).
  const opening = hourOf(facility.openingTime);
  const closing = hourOf(facility.closingTime);
  return Array.from({ length: closing - opening }, (_, index) => {
    const hour = index + opening;
    const isPast = date < today || (date === today && (hour < currentHour || (hour === currentHour && currentMinute > 0)));
    const value = (patternNumber(facility) * 11 + Number(date.slice(-2)) * 13 + hour * 5) % 11;
    const startTime = dateTimeInBucharest(date, hour);
    const endTime = dateTimeInBucharest(date, hour + 1);
    const bookingsForSlot = mockBookings.filter(
      (booking) =>
        booking.facility.id === facilityId &&
        booking.status !== "cancelled" &&
        booking.startTime === startTime &&
        booking.endTime === endTime,
    );
    const status: SlotStatus = isPast
      ? "past"
      : !facility.active
        ? "closed"
      : value === 0
        ? "maintenance"
        : value === 1
          ? "university_course"
          : value === 2
            ? "university_event"
            : bookingsForSlot.length >= capacity || value === 3 || value === 4
              ? "booked"
              : "free";
    const labels: Partial<Record<SlotStatus, string>> = {
      booked: "Ocupat",
      university_course: "Curs USV",
      university_event: "Eveniment USV",
      maintenance: "Mentenanță",
      past: "Interval trecut",
      closed: "Închis",
    };

    return {
      startTime,
      endTime,
      status,
      label: labels[status] ?? null,
      bookable: status === "free",
      capacity,
      freeSpots: status === "free" ? capacity - bookingsForSlot.length : 0,
      bookedByMe: false,
      waitlistAvailable: status === "booked",
      waitlistCount: status === "booked" ? (value % 3) + 1 : 0,
    };
  });
}

function availabilityFor(facilityId: string, from: string, to: string): FacilityAvailability {
  if (!validDate(from) || !validDate(to)) throw new Error("Availability requires valid from and to dates");

  const fromTime = Date.parse(`${from}T00:00:00.000Z`);
  const toTime = Date.parse(`${to}T00:00:00.000Z`);
  const daysBetween = (toTime - fromTime) / 86_400_000;
  if (daysBetween < 0 || daysBetween > 14) {
    throw new Error("Availability date range must be between 0 and 14 days");
  }

  const facility = findFacility(facilityId);
  const days = Array.from({ length: daysBetween + 1 }, (_, index) => {
    const date = new Date(fromTime + index * 86_400_000).toISOString().slice(0, 10);
    return {
      date,
      isToday: date === dateInBucharest(),
      open: facility.openingTime,
      close: facility.closingTime,
      slots: slotsForDate(facilityId, date),
    };
  });

  return {
    facilityId,
    timezone,
    from,
    to,
    generatedAt: new Date().toISOString(),
    days,
  };
}

/**
 * Facilitatea în forma din API (`Facility` din Swagger, plus `pricing` și `capacity`,
 * pe care le trimite și backend-ul). Cele dezactivate apar `closed`, fără loc liber.
 */
function toFacilityResponse(source: StoredFacility, date: string): Facility {
  const nextFreeSlot = source.active
    ? (slotsForDate(source.id, date).find((slot) => slot.status === "free" && slot.bookable) ?? null)
    : null;

  return {
    id: source.id,
    name: source.name,
    description: shownDescription(source),
    campus: source.campus,
    // Facilitățile inițiale au imaginile incluse în aplicație; cele noi, adresa dată de administrator.
    imageUrl: source.imageUrl ?? (source.number !== null ? facilityImages[source.number] : null),
    sports: source.sports.map((code) => ({ code, label: SPORT_LABELS[code] })),
    amenities: source.amenities.map((code) => ({ code, label: AMENITY_LABELS[code] })),
    status: source.active ? "operational" : "closed",
    statusNote: null,
    openingTime: source.openingTime,
    closingTime: source.closingTime,
    slotDurationMinutes: 60,
    timezone,
    nextFreeSlot: nextFreeSlot
      ? { startTime: nextFreeSlot.startTime, endTime: nextFreeSlot.endTime }
      : null,
    pricing: { currency: "RON", fullPrice: source.fullPrice, reducedPrice: source.reducedPrice },
    capacity: source.capacity,
    rating: ratingSummary(source.id),
  };
}

/** Facilitatea `id` în forma din API (răspunsul la POST / PUT /admin/facilities în adminMock). */
export function facilityResponse(id: string): Facility {
  return toFacilityResponse(findFacility(id), dateInBucharest());
}

function listFacilities(path: string): FacilityListResponse {
  const query = new URLSearchParams(path.split("?")[1] ?? "");
  const date = query.get("date") ?? dateInBucharest();
  if (!validDate(date)) throw new Error("Facility date must be a valid YYYY-MM-DD value");

  const search = query.get("q")?.trim().toLocaleLowerCase();
  const sport = query.get("sport");
  const requiredAmenities = (query.get("amenities") ?? "").split(",").filter(Boolean);
  const includeUnavailable = query.get("includeUnavailable") !== "false";
  const page = Number(query.get("page") ?? 1);
  const pageSize = Number(query.get("pageSize") ?? 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new Error("Invalid facility pagination parameters");
  }

  const items = allFacilities()
    .map((item) => toFacilityResponse(item, date))
    .filter((item) => includeUnavailable || item.status === "operational")
    .filter((item) => !sport || item.sports.some((entry) => entry.code === sport))
    .filter((item) => requiredAmenities.every((code) => item.amenities.some((amenity) => amenity.code === code)))
    .filter((item) => {
      if (!search) return true;
      return [item.name, ...item.sports.map((entry) => entry.label)]
        .join(" ")
        .toLocaleLowerCase()
        .includes(search);
    });
  const start = (page - 1) * pageSize;

  return {
    page,
    pageSize,
    totalItems: items.length,
    totalPages: Math.ceil(items.length / pageSize),
    items: items.slice(start, start + pageSize),
  };
}

/**
 * GET /rules — regulamentul platformei (public; aceleași texte ca în Figma „Ajutor și regulament”).
 * `parameters` sunt valorile pe care se bazează regulile (durata unui interval, cota lunară etc.).
 */
const RULES = {
  version: "2026-10",
  rules: [
    {
      code: "01",
      title: "Identitate și acces",
      description:
        "SSO verifică apartenența la USV. Studenții și cadrele didactice au prioritate; publicul extern vede intervalele eligibile rămase.",
    },
    {
      code: "02",
      title: "Disponibilitate și capacitate",
      description:
        "Rezervarea se face pe un interval disponibil. Bazinul are 4 culoare: câte o rezervare pe culoar, cu maximum 4 rezervări simultane de o oră.",
    },
    {
      code: "03",
      title: "Anulare de către utilizator",
      description: "Anularea este permisă cu cel puțin 2 ore înainte. Intervalul sau culoarul rezervat devine din nou disponibil.",
    },
    {
      code: "04",
      title: "Prioritate universitară",
      description: "Cursurile și evenimentele blochează intervalele. Conflictele se revizuiesc înainte de publicare.",
    },
    {
      code: "05",
      title: "Mentenanță și deblocare",
      description:
        "Închiderea anulează rezervările afectate și notifică utilizatorii. Redeschiderea se face numai după confirmarea siguranței.",
    },
  ],
  parameters: {
    slotDurationMinutes: 60,
    monthlyIncludedBookings: 4,
    paymentTimeoutMinutes: 15,
    currency: "RON",
    minCancellationNoticeHours: 2,
    reminderLeadHours: 24,
    timezone: "Europe/Bucharest",
  },
};

export function mockApiHandler(path: string, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", body?: unknown) {
  const waitlistResult = mockWaitlistHandler(path, method, body);
  if (waitlistResult !== undefined) return waitlistResult;
  if (path.startsWith("/notifications")) return mockNotificationsHandler(path, method, body);
  if (path.startsWith("/bookings/quick-cancel/")) return mockQuickCancel(path, method);
  if (path === "/users/me/notification-preferences") return mockNotificationPreferences(method, body);
  if (path.startsWith("/facility-reports")) return mockReportsHandler(path, method, body);
  const ratingResult = mockRatingsHandler(path, method, body);
  if (ratingResult !== undefined) return ratingResult;

  // Filtrele catalogului (GET /sports, GET /amenities), din aceleași nume ca facilitățile.
  if (path === "/sports" && method === "GET") {
    return { success: true, data: Object.entries(SPORT_LABELS).map(([code, label]) => ({ code, label })) };
  }
  if (path === "/amenities" && method === "GET") {
    return { success: true, data: Object.entries(AMENITY_LABELS).map(([code, label]) => ({ code, label })) };
  }
  // GET /facilities/{id}/next-free-slots: primele intervale libere din următoarele 14 zile.
  const nextFreeMatch = path.match(/^\/facilities\/([^/?]+)\/next-free-slots(?:\?(.*))?$/);
  if (nextFreeMatch && method === "GET") {
    const facility = findFacility(decodeURIComponent(nextFreeMatch[1]));
    const limit = Math.min(20, Math.max(1, Number(new URLSearchParams(nextFreeMatch[2] ?? "").get("limit") ?? 5)));
    const found: Array<{ startTime: string; endTime: string }> = [];
    for (let day = 0; day < 14 && found.length < limit && facility.active; day += 1) {
      for (const slot of slotsForDate(facility.id, shiftDate(dateInBucharest(), day))) {
        if (slot.status === "free" && slot.bookable !== false && found.length < limit) {
          found.push({ startTime: slot.startTime, endTime: slot.endTime });
        }
      }
    }
    return { success: true, data: found };
  }

  if (path === "/rules" && method === "GET") {
    return { success: true, data: RULES };
  }

  if (path.startsWith("/users/me/quota") && method === "GET") {
    // Ca în designul „Programările mele”: toate cele 4 rezervări incluse sunt folosite.
    const month = dateInBucharest().slice(0, 7);
    const [year, monthNumber] = month.split("-").map(Number);
    const resetsOn = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
    return {
      success: true,
      data: {
        month,
        included: 4,
        used: 4,
        remaining: 0,
        resetsOn,
        priority: true,
        limitReached: true,
        appliesTo: "student",
      },
    };
  }

  if ((path === "/facilities" || path.startsWith("/facilities?")) && method === "GET") {
    return listFacilities(path);
  }

  if (method === "GET") {
    const availabilityMatch = path.match(/^\/facilities\/([^/]+)\/availability(?:\?(.*))?$/);
    if (availabilityMatch) {
      const [, encodedId, queryString = ""] = availabilityMatch;
      const query = new URLSearchParams(queryString);
      const from = query.get("from");
      const to = query.get("to");
      if (!from || !to) throw new Error("Availability requires from and to query parameters");
      return availabilityFor(decodeURIComponent(encodedId), from, to);
    }

    const facilityMatch = path.match(/^\/facilities\/([^/?]+)$/);
    if (facilityMatch) {
      const id = decodeURIComponent(facilityMatch[1]);
      return toFacilityResponse(findFacility(id), dateInBucharest());
    }
  }

  if (path === "/bookings" && method === "POST") {
    const payload = body as {
      facilityId: string;
      startTime: string;
      endTime: string;
      notes?: string;
      expectedPrice?: number;
    };

    const facility = findFacility(payload.facilityId);
    const availableSlot = slotsForDate(payload.facilityId, payload.startTime.slice(0, 10)).find(
      (slot) => slot.startTime === payload.startTime && slot.endTime === payload.endTime,
    );
    if (!availableSlot || availableSlot.status !== "free" || availableSlot.bookable === false) {
      throw new Error("Intervalul nu mai este disponibil. Alege altă oră.");
    }

    const code = `USV-${Math.floor(1000 + Math.random() * 9000)}`;
    const booking: BookingResponse = {
      id: randomId(),
      code,
      facility: {
        id: payload.facilityId,
        name: facility.name,
        campus: facility.campus,
      },
      startTime: payload.startTime,
      endTime: payload.endTime,
      durationMinutes: 60,
      status: "confirmed",
      usesIncludedQuota: true,
      // Momentul creării: „Programările mele” arată mesajul „Rezervare confirmată”
      // pentru rezervarea făcută chiar acum, ca la backend-ul real.
      createdAt: new Date().toISOString(),
    };
    const quote = priceQuote(payload.facilityId, payload.startTime, mockBookings);
    priceNewBooking(booking, quote, payload.expectedPrice);
    mockBookings.push(booking);
    return { success: true, data: booking };
  }

  if (path.startsWith("/bookings/price-quote?") && method === "GET") {
    const query = new URLSearchParams(path.split("?")[1]);
    const facilityId = query.get("facilityId") ?? "";
    const startTime = query.get("startTime") ?? "";
    // Facilitatea trebuie să existe (altfel eroare, ca până acum); prețurile vin din facilityStore.
    return { success: true, data: priceQuote(findFacility(facilityId).id, startTime, mockBookings) };
  }

  // GET /payments: plățile mele, cu facilitatea și intervalul rezervării (ca în backend).
  if ((path === "/payments" || path.startsWith("/payments?")) && method === "GET") {
    const query = new URLSearchParams(path.split("?")[1] ?? "");
    const status = query.get("status");
    const page = Math.max(1, Number(query.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize") ?? 20)));
    const items = listPayments()
      .filter((payment) => !status || payment.status === status)
      .map((payment) => {
        const booking = mockBookings.find((b) => b.id === payment.bookingId);
        return {
          ...payment,
          facility: booking ? { id: booking.facility.id, name: booking.facility.name } : undefined,
          slot: booking ? { startTime: booking.startTime, endTime: booking.endTime } : undefined,
        };
      });
    return {
      success: true,
      data: {
        page,
        pageSize,
        totalItems: items.length,
        totalPages: Math.ceil(items.length / pageSize),
        items: items.slice((page - 1) * pageSize, page * pageSize),
      },
    };
  }

  // GET /payments/{id}/receipt: o chitanță PDF demo (doar pentru plățile încasate).
  const receiptMatch = path.match(/^\/payments\/([^/?]+)\/receipt$/);
  if (receiptMatch && method === "GET") {
    const payment = getPayment(decodeURIComponent(receiptMatch[1]));
    if (payment.status !== "succeeded" && payment.status !== "refunded") {
      throw new ApiError("Plata nu este încasată, deci nu are chitanță.", 409, "PAYMENT_NOT_COMPLETED");
    }
    return { content: demoReceiptPdf(payment), filename: `chitanta-${payment.receiptNumber ?? payment.id}.pdf`, type: "application/pdf" };
  }

  const paymentMatch = path.match(/^\/payments\/([^/?]+)$/);
  if (paymentMatch && method === "GET") {
    return { success: true, data: getPayment(decodeURIComponent(paymentMatch[1])) };
  }

  const confirmPaymentMatch = path.match(/^\/payments\/([^/]+)\/confirm$/);
  if (confirmPaymentMatch && method === "POST") {
    const token = (body as { paymentMethodToken?: string } | undefined)?.paymentMethodToken ?? "";
    return { success: true, data: confirmPayment(decodeURIComponent(confirmPaymentMatch[1]), token, mockBookings) };
  }

  if (path.startsWith("/bookings?") && method === "GET") {
    return {
      success: true,
      data: {
        page: 1,
        pageSize: 20,
        totalItems: mockBookings.length,
        totalPages: mockBookings.length ? 1 : 0,
        items: mockBookings,
      },
    };
  }

  if (path.startsWith("/bookings/") && method === "GET") {
    const id = path.split("/").at(-1) ?? "mock-1";
    const booking = mockBookings.find((item) => item.id === id);
    if (!booking) throw new Error(`Booking not found: ${id}`);
    return { success: true, data: booking };
  }

  // PATCH /bookings/{id}: mutarea într-un interval liber al aceleiași facilități (cu cel puțin 2 ore înainte).
  const moveMatch = path.match(/^\/bookings\/([^/?]+)$/);
  if (moveMatch && method === "PATCH") {
    const booking = mockBookings.find((item) => item.id === decodeURIComponent(moveMatch[1]));
    if (!booking) throw new ApiError("Rezervarea nu există.", 404, "NOT_FOUND");
    if (booking.status !== "confirmed") throw new ApiError("Rezervarea nu mai este activă.", 409, "INVALID_BOOKING_STATE");
    if (Date.parse(booking.startTime) - Date.now() < 2 * 3_600_000) {
      throw new ApiError("Rezervarea nu mai poate fi modificată cu mai puțin de 2 ore înainte.", 422, "MODIFICATION_WINDOW_EXPIRED");
    }
    const payload = (body ?? {}) as { startTime?: string; endTime?: string };
    const slot = slotsForDate(booking.facility.id, String(payload.startTime ?? "").slice(0, 10)).find(
      (item) => Date.parse(item.startTime) === Date.parse(String(payload.startTime)),
    );
    if (!slot || slot.status !== "free" || slot.bookable === false) {
      throw new ApiError("Intervalul nu mai este disponibil. Alege altă oră.", 409, "SLOT_ALREADY_BOOKED");
    }
    const moved = { ...booking, startTime: slot.startTime, endTime: slot.endTime, updatedAt: new Date().toISOString() };
    mockBookings.splice(mockBookings.indexOf(booking), 1, moved);
    return { success: true, data: moved };
  }

  const cancelMatch = path.match(/^\/bookings\/([^/]+)\/cancel$/);
  if (cancelMatch && method === "POST") {
    const booking = mockBookings.find((item) => item.id === cancelMatch[1]);
    if (!booking) throw new Error(`Booking not found: ${cancelMatch[1]}`);
    const cancelled = {
      ...booking,
      status: "cancelled" as const,
      canCancel: false,
      cancelledAt: new Date().toISOString(),
      cancelledBy: "user" as const,
      quotaRefunded: booking.usesIncludedQuota ?? false,
      cancelReason:
        body && typeof body === "object" && "reason" in body
          ? String(body.reason)
          : null,
    };
    refundForCancellation(cancelled);
    mockBookings.splice(mockBookings.indexOf(booking), 1, cancelled);
    return {
      success: true,
      data: {
        booking: cancelled,
        quotaRestored: cancelled.quotaRefunded,
        waitlistNotified: 0,
      },
    };
  }

  const releaseMatch = path.match(/^\/bookings\/([^/]+)\/release-early$/);
  if (releaseMatch && method === "POST") {
    const booking = mockBookings.find((item) => item.id === releaseMatch[1]);
    if (!booking) throw new Error(`Booking not found: ${releaseMatch[1]}`);
    const released = { ...booking, status: "completed" as const, canReleaseEarly: false };
    mockBookings.splice(mockBookings.indexOf(booking), 1, released);
    return { success: true, data: released };
  }

  throw new Error(`No mock defined for ${method} ${path}`);
}

// ---------- Date demo pentru „Programările mele” (doar în modul mock) ----------
// Reproduc situația din designul Figma: o rezervare azi (în desfășurare, deci se poate elibera
// anticipat), una mâine la bazin, două finalizate în istoric și o intrare pe lista de așteptare.
function shiftDate(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

function seedBooking(
  id: string,
  code: string,
  facilityId: number,
  date: string,
  hour: number,
  status: BookingResponse["status"],
  card: "tok_visa" | "tok_mastercard" = "tok_visa",
) {
  const apiId = facilityIds[facilityId];
  const facility = findFacility(apiId);
  const booking: BookingResponse = {
    id,
    code,
    facility: { id: apiId, name: facility.name, campus: facility.campus },
    startTime: dateTimeInBucharest(date, hour),
    endTime: dateTimeInBucharest(date, hour + 1),
    durationMinutes: 60,
    status,
    usesIncludedQuota: true,
    priceTier: "reduced",
    createdAt: status === "confirmed" && date === dateInBucharest() ? new Date().toISOString() : dateTimeInBucharest(shiftDate(date, -3), 10),
  };
  seedPaidBooking(booking, card);
  mockBookings.push(booking);
}

const demoToday = dateInBucharest();
const demoHour = Math.min(
  20,
  Math.max(8, Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(new Date()))),
);
seedBooking("demo-1", `USV-${demoToday.slice(5, 7)}${demoToday.slice(8)}-184`, 2, demoToday, demoHour, "confirmed");
seedBooking("demo-2", `USV-${shiftDate(demoToday, 1).slice(5).replace("-", "")}-201`, 3, shiftDate(demoToday, 1), 16, "confirmed", "tok_mastercard");
seedBooking("demo-3", "USV-HIST-1", 1, shiftDate(demoToday, -7), 19, "completed");
seedBooking("demo-4", "USV-HIST-2", 2, shiftDate(demoToday, -14), 18, "completed");

type MockWaitlistEntry = {
  id: string;
  facility: { id: string; name: string };
  startTime: string;
  endTime: string;
  position: number | null;
  status: "active" | "offered" | "fulfilled" | "declined" | "expired" | "cancelled";
  replaceBookingId: string | null;
  offerExpiresAt: string | null;
  createdAt: string;
};

// Două intrări demo: una activă (o cerere de mutare) și o ofertă primită, ca acceptarea
// și refuzul să se poată încerca în modul mock.
const mockWaitlist: MockWaitlistEntry[] = [
  {
    id: "wait-1",
    facility: { id: facilityIds[2], name: findFacility(facilityIds[2]).name },
    startTime: dateTimeInBucharest(shiftDate(demoToday, 1), 15),
    endTime: dateTimeInBucharest(shiftDate(demoToday, 1), 16),
    position: 2,
    status: "active",
    replaceBookingId: "demo-2",
    offerExpiresAt: null,
    createdAt: new Date().toISOString(),
  },
  {
    id: "wait-2",
    facility: { id: facilityIds[1], name: findFacility(facilityIds[1]).name },
    startTime: dateTimeInBucharest(shiftDate(demoToday, 2), 18),
    endTime: dateTimeInBucharest(shiftDate(demoToday, 2), 19),
    position: 1,
    status: "offered",
    replaceBookingId: null,
    offerExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    createdAt: new Date(Date.now() - 86_400_000).toISOString(),
  },
];

const isOpen = (entry: MockWaitlistEntry) => entry.status === "active" || entry.status === "offered";

/** POST /waitlist: doar pe un interval ocupat, o singură înscriere pe interval. */
function joinMockWaitlist(body: unknown): MockWaitlistEntry {
  const payload = (body ?? {}) as { facilityId?: string; startTime?: string; endTime?: string; replaceBookingId?: string | null };
  const facility = findFacility(String(payload.facilityId ?? ""));
  const startTime = String(payload.startTime ?? "");
  const slot = slotsForDate(facility.id, startTime.slice(0, 10)).find((item) => Date.parse(item.startTime) === Date.parse(startTime));
  if (!slot) throw new ApiError("Intervalul nu există.", 404, "NOT_FOUND");
  if (slot.status === "free") {
    throw new ApiError("Intervalul este liber: îl poți rezerva direct.", 409, "SLOT_IS_FREE_BOOK_DIRECTLY");
  }
  if (slot.status !== "booked") {
    throw new ApiError("Intervalul este blocat și nu are listă de așteptare.", 409, "WAITLIST_NOT_AVAILABLE_FOR_BLOCKED_SLOT");
  }
  if (mockWaitlist.some((e) => isOpen(e) && e.facility.id === facility.id && Date.parse(e.startTime) === Date.parse(startTime))) {
    throw new ApiError("Ești deja pe lista de așteptare pentru acest interval.", 409, "ALREADY_ON_WAITLIST");
  }
  const replaceBookingId = payload.replaceBookingId ? String(payload.replaceBookingId) : null;
  if (replaceBookingId && !mockBookings.some((b) => b.id === replaceBookingId && b.status === "confirmed")) {
    throw new ApiError("Rezervarea de mutat nu mai este activă.", 409, "INVALID_BOOKING_STATE");
  }
  const entry: MockWaitlistEntry = {
    id: `wait-${randomId().slice(0, 8)}`,
    facility: { id: facility.id, name: facility.name },
    startTime: slot.startTime,
    endTime: slot.endTime,
    position: (slot.waitlistCount ?? 0) + 1,
    status: "active",
    replaceBookingId,
    offerExpiresAt: null,
    createdAt: new Date().toISOString(),
  };
  mockWaitlist.push(entry);
  return entry;
}

/** Oferta unei intrări, cu aceleași erori ca backend-ul (expirată / fără ofertă). */
function ownOffer(id: string): MockWaitlistEntry {
  const entry = mockWaitlist.find((item) => item.id === id);
  if (!entry) throw new ApiError(`Intrarea ${id} nu există.`, 404, "NOT_FOUND");
  if (entry.status === "offered" && entry.offerExpiresAt && Date.parse(entry.offerExpiresAt) <= Date.now()) {
    entry.status = "expired";
  }
  if (entry.status === "expired") throw new ApiError("Oferta a expirat.", 409, "OFFER_EXPIRED");
  if (entry.status !== "offered") throw new ApiError("Nu există o ofertă activă pentru această intrare.", 409, "NO_ACTIVE_OFFER");
  return entry;
}

/** POST /waitlist/{id}/accept: rezervare nouă (cu preț, neplătită) sau mutarea celei vechi. */
function acceptMockOffer(id: string): BookingResponse {
  const entry = ownOffer(id);
  const facility = findFacility(entry.facility.id);
  const old = entry.replaceBookingId ? mockBookings.find((b) => b.id === entry.replaceBookingId) : undefined;
  const booking: BookingResponse = {
    id: randomId(),
    code: `USV-${Math.floor(1000 + Math.random() * 9000)}`,
    facility: { id: facility.id, name: facility.name, campus: facility.campus },
    startTime: entry.startTime,
    endTime: entry.endTime,
    durationMinutes: 60,
    status: "confirmed",
    usesIncludedQuota: old?.usesIncludedQuota ?? true,
    createdAt: new Date().toISOString(),
  };
  if (old) {
    // Mutarea păstrează tariful și plata rezervării vechi; cea veche se anulează.
    Object.assign(booking, { priceTier: old.priceTier, price: old.price, payment: old.payment });
    mockBookings.splice(mockBookings.indexOf(old), 1, { ...old, status: "cancelled", canCancel: false, cancelledBy: "user" });
  } else {
    priceNewBooking(booking, priceQuote(facility.id, entry.startTime, mockBookings));
  }
  mockBookings.push(booking);
  entry.status = "fulfilled";
  return booking;
}

export function mockWaitlistHandler(path: string, method: string, body?: unknown) {
  if (path === "/waitlist" && method === "GET") {
    return { success: true, data: mockWaitlist.filter(isOpen) };
  }
  if (path === "/waitlist" && method === "POST") {
    return { success: true, data: joinMockWaitlist(body) };
  }
  const leaveMatch = path.match(/^\/waitlist\/([^/]+)$/);
  if (leaveMatch && method === "DELETE") {
    const entry = mockWaitlist.find((item) => item.id === leaveMatch[1]);
    if (entry) entry.status = "cancelled";
    return { success: true, data: undefined };
  }
  const answerMatch = path.match(/^\/waitlist\/([^/]+)\/(accept|decline)$/);
  if (answerMatch && method === "POST") {
    const id = decodeURIComponent(answerMatch[1]);
    if (answerMatch[2] === "accept") return { success: true, data: acceptMockOffer(id) };
    ownOffer(id).status = "declined";
    return { success: true, data: undefined };
  }
  return undefined;
}


// ---------- Notificările utilizatorului (doar în modul mock) ----------
// GET /notifications?tab=, GET /notifications/unread-count, PATCH /notifications/{id},
// POST /notifications/read-all. Ca în backend, butonul cardului se calculează la citire:
// oferta doar cât timp intrarea e „offered”, „Vezi rezervarea” doar pentru o rezervare
// confirmată care nu s-a încheiat, „Eliberează locul” doar la reminder.

type MockNotification = {
  id: string;
  category: string;
  priority: "normal" | "urgent";
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  bookingId: string | null;
  waitlistEntryId: string | null;
};

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const mockNotifications: MockNotification[] = [
  {
    id: "ntf-u1",
    category: "waitlist_offer",
    priority: "urgent",
    title: "S-a eliberat un loc: Teren de fotbal",
    body: "Intervalul pe care îl așteptai este liber. Acceptă oferta înainte să expire.",
    readAt: null,
    createdAt: minutesAgo(5),
    bookingId: null,
    waitlistEntryId: "wait-2",
  },
  {
    id: "ntf-u2",
    category: "reminder",
    priority: "normal",
    title: "Mâine ai rezervare: Bazin de înot",
    body: "Rezervarea începe mâine la 16:00. Nu uita echipamentul.",
    readAt: null,
    createdAt: minutesAgo(40),
    bookingId: "demo-2",
    waitlistEntryId: null,
  },
  {
    id: "ntf-u3",
    category: "booking_confirmation",
    priority: "normal",
    title: "Rezervare confirmată: Sală fitness",
    body: "Te așteptăm la Sala fitness. Confirmarea a fost trimisă și pe e-mail.",
    readAt: minutesAgo(100),
    createdAt: minutesAgo(120),
    bookingId: "demo-1",
    waitlistEntryId: null,
  },
  {
    id: "ntf-u4",
    category: "maintenance",
    priority: "urgent",
    title: "Mentenanță la Sala de sport",
    body: "Sala de sport este închisă vineri între 08:00 și 12:00. Rezervările afectate au fost anulate, iar ora a revenit în cotă.",
    readAt: minutesAgo(1400),
    createdAt: minutesAgo(1500),
    bookingId: null,
    waitlistEntryId: null,
  },
];

const NOTIFICATION_TABS: Record<string, string[] | null> = {
  all: null,
  unread: null,
  bookings: ["booking_confirmation", "reminder", "cancellation", "payment_receipt", "payment_refund", "payment_expired"],
  waitlist: ["waitlist_offer"],
  campus_incidents: ["university_activity", "maintenance", "incident_urgent", "reopening", "report_update"],
};

function notificationJson(n: MockNotification) {
  const entry = n.waitlistEntryId ? mockWaitlist.find((e) => e.id === n.waitlistEntryId) : undefined;
  const booking = n.bookingId ? mockBookings.find((b) => b.id === n.bookingId) : undefined;
  const offerOpen =
    entry?.status === "offered" && (!entry.offerExpiresAt || Date.parse(entry.offerExpiresAt) > Date.now());
  const replaced = entry?.replaceBookingId ? mockBookings.find((b) => b.id === entry.replaceBookingId) : undefined;
  const clock = (iso: string) =>
    new Intl.DateTimeFormat("ro-RO", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  let action: { type: string; label: string; href: string } | null = null;
  if (offerOpen && entry) {
    action = {
      type: "accept_waitlist_offer",
      label: entry.replaceBookingId ? `Solicită mutarea la ${clock(entry.startTime)}` : `Rezervă intervalul de la ${clock(entry.startTime)}`,
      href: `/waitlist/${entry.id}/accept`,
    };
  } else if (booking?.status === "confirmed" && Date.parse(booking.endTime) > Date.now()) {
    action =
      n.category === "reminder"
        ? { type: "quick_cancel", label: "Nu mai poți ajunge? Eliberează locul", href: `/bookings/quick-cancel/mock-qc.${booking.id}.token` }
        : { type: "open_booking", label: "Vezi rezervarea", href: `/bookings/${booking.id}` };
  }
  return {
    id: n.id,
    category: n.category,
    priority: n.priority,
    title: n.title,
    body: n.body,
    read: n.readAt !== null,
    readAt: n.readAt,
    createdAt: n.createdAt,
    deliveredVia: ["in_app"],
    related: { bookingId: n.bookingId, facilityId: null, waitlistEntryId: n.waitlistEntryId, incidentId: null },
    action,
    offer:
      offerOpen && entry
        ? {
            current: replaced ? { startTime: replaced.startTime, endTime: replaced.endTime } : null,
            alternative: { startTime: entry.startTime, endTime: entry.endTime },
            replacesNotAdds: Boolean(entry.replaceBookingId),
            offerExpiresAt: entry.offerExpiresAt,
          }
        : null,
  };
}

const unreadNotifications = () => mockNotifications.filter((n) => n.readAt === null).length;

function mockNotificationsHandler(path: string, method: string, body?: unknown) {
  const [route, queryString = ""] = path.split("?");
  const query = new URLSearchParams(queryString);
  if (route === "/notifications" && method === "GET") {
    const tab = query.get("tab") ?? "all";
    const categories = NOTIFICATION_TABS[tab];
    if (categories === undefined) throw new ApiError("Tab necunoscut.", 400, "VALIDATION_ERROR");
    const page = Math.max(1, Number(query.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize") ?? 20)));
    const items = [...mockNotifications]
      .filter((n) => (tab === "unread" ? n.readAt === null : !categories || categories.includes(n.category)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      success: true,
      data: {
        page,
        pageSize,
        totalItems: items.length,
        totalPages: Math.ceil(items.length / pageSize),
        unreadCount: unreadNotifications(),
        items: items.slice((page - 1) * pageSize, page * pageSize).map(notificationJson),
      },
    };
  }
  if (route === "/notifications/unread-count" && method === "GET") {
    return { success: true, data: { unreadCount: unreadNotifications() } };
  }
  if (route === "/notifications/read-all" && method === "POST") {
    const now = new Date().toISOString();
    for (const n of mockNotifications) n.readAt ??= now;
    return { success: true, data: undefined };
  }
  const one = /^\/notifications\/([A-Za-z0-9_-]{1,64})$/.exec(route);
  const notification = one ? mockNotifications.find((n) => n.id === one[1]) : undefined;
  if (!notification) throw new ApiError("Notificarea nu există.", 404, "NOT_FOUND");
  if (method === "PATCH") {
    const read = (body as { read?: unknown } | undefined)?.read;
    if (typeof read !== "boolean") throw new ApiError("Trimite { read: true | false }.", 400, "VALIDATION_ERROR");
    notification.readAt = read ? (notification.readAt ?? new Date().toISOString()) : null;
  }
  return { success: true, data: notificationJson(notification) };
}


// ---------- Anularea rapidă din reminder (doar în modul mock) ----------
// Tokenul demo are forma „mock-qc.{idRezervare}.token” (vezi reminderul din notificări).
// Regulile sunt ca în backend: rezervare confirmată, cu cel puțin 2 ore înainte.

function mockQuickCancel(path: string, method: string): unknown {
  const token = decodeURIComponent(path.slice("/bookings/quick-cancel/".length));
  const bookingId = /^mock-qc\.([A-Za-z0-9_-]+)\.token$/.exec(token)?.[1];
  const booking = bookingId ? mockBookings.find((b) => b.id === bookingId) : undefined;
  if (!booking) throw new ApiError("Linkul de anulare nu este valid.", 404, "NOT_FOUND");
  if (Date.parse(booking.startTime) <= Date.now()) {
    throw new ApiError("Linkul a expirat: rezervarea a început deja.", 410, "LINK_EXPIRED");
  }
  const reason =
    booking.status !== "confirmed"
      ? "BOOKING_NOT_CANCELLABLE_IN_STATE"
      : Date.parse(booking.startTime) - Date.now() < 2 * 3_600_000
        ? "CANCELLATION_WINDOW_EXPIRED"
        : null;
  if (method === "GET") {
    return { success: true, data: { booking, canCancel: reason === null, reasonIfNot: reason } };
  }
  if (method === "POST") {
    if (reason === "BOOKING_NOT_CANCELLABLE_IN_STATE") throw new ApiError("Rezervarea nu mai este activă.", 409, reason);
    if (reason) throw new ApiError("Mai puțin de 2 ore până la început.", 422, reason);
    // Aceeași anulare ca POST /bookings/{id}/cancel (cota și rambursarea).
    return mockApiHandler(`/bookings/${booking.id}/cancel`, "POST");
  }
  throw new ApiError("Metodă nepermisă.", 405, "METHOD_NOT_ALLOWED");
}


// ---------- Preferințele de notificare (doar în modul mock) ----------
// Ca în backend: „În aplicație” mereu pornit, e-mailul general și pe categorii,
// incidentele urgente mereu pe e-mail.

const PREFERENCE_CATEGORIES = [
  "booking_confirmation", "reminder", "cancellation", "waitlist_offer", "university_activity", "maintenance",
  "incident_urgent", "reopening", "payment_receipt", "payment_refund", "payment_expired", "report_update",
];
const mockPreferences = { emailEnabled: true, muted: new Set<string>() };

function preferencesJson() {
  return {
    channels: {
      email: { enabled: mockPreferences.emailEnabled, address: "student.usv@student.usv.ro" },
    },
    categories: PREFERENCE_CATEGORIES.map((category) => ({
      category,
      channels:
        category === "incident_urgent" || !mockPreferences.muted.has(category) ? ["in_app", "email"] : ["in_app"],
    })),
  };
}

function mockNotificationPreferences(method: string, body: unknown): unknown {
  if (method === "PUT") {
    const payload = (body ?? {}) as {
      channels?: { email?: { enabled?: unknown } };
      categories?: Array<{ category?: unknown; channels?: unknown }>;
    };
    for (const row of payload.categories ?? []) {
      const channels = Array.isArray(row.channels) ? row.channels : [];
      if (!channels.includes("in_app")) throw new ApiError("Notificările în aplicație nu pot fi oprite.", 422, "IN_APP_REQUIRED");
      if (row.category === "incident_urgent" && !channels.includes("email")) {
        throw new ApiError("Incidentele urgente rămân active pe e-mail.", 422, "URGENT_CHANNEL_REQUIRED");
      }
    }
    const enabled = payload.channels?.email?.enabled;
    if (typeof enabled === "boolean") mockPreferences.emailEnabled = enabled;
    for (const row of payload.categories ?? []) {
      const category = String(row.category);
      if (!PREFERENCE_CATEGORIES.includes(category)) continue;
      if (Array.isArray(row.channels) && row.channels.includes("email")) mockPreferences.muted.delete(category);
      else mockPreferences.muted.add(category);
    }
  }
  return { success: true, data: preferencesJson() };
}


// ---------- Chitanța PDF demo (doar în modul mock) ----------
// Un PDF minim, valid, scris de mână: o pagină A5 cu rândurile chitanței, în fontul
// standard Helvetica (fără diacritice, pe care fontul standard nu le are). În backend
// chitanța reală o generează serverul (fpdf2, cu diacritice).

function demoReceiptPdf(payment: ReturnType<typeof getPayment>): Uint8Array<ArrayBuffer> {
  const booking = mockBookings.find((b) => b.id === payment.bookingId);
  const ascii = (value: string) =>
    value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "-").replace(/[()\\]/g, "\\$&");
  const when = (iso?: string | null) =>
    iso
      ? new Intl.DateTimeFormat("ro-RO", { timeZone: timezone, dateStyle: "short", timeStyle: "short" }).format(new Date(iso))
      : "-";
  const lines: Array<[number, string]> = [
    [14, "Chitanta (mod demo)"],
    [10, payment.receiptNumber ?? ""],
    [10, ""],
    [10, `Rezervare: ${payment.bookingCode}`],
    [10, `Facilitate: ${booking?.facility.name ?? "-"}`],
    [10, `Interval: ${when(booking?.startTime)}`],
    [10, `Tarif: ${payment.priceTier === "full" ? "pret intreg" : "pret redus"}`],
    [10, `Suma: ${payment.amount.amount.toFixed(2).replace(".", ",")} lei`],
    [10, `Platita la: ${when(payment.paidAt)}`],
    [10, `Card: ${payment.card?.brand ?? "-"} **** ${payment.card?.last4 ?? ""}`],
    ...(payment.refunds ?? []).map((r): [number, string] => [10, `Rambursare: ${r.amount.amount.toFixed(2).replace(".", ",")} lei`]),
  ];
  let y = 560;
  const text = lines
    .map(([size, line]) => {
      const row = `BT /F1 ${size} Tf 40 ${y} Td (${ascii(line)}) Tj ET`;
      y -= size + 10;
      return row;
    })
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 595] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}


// ---------- Evaluările (doar în modul mock) ----------
// Evaluările altor utilizatori (fără autori) și ale utilizatorului demo, legate de rezervările
// lui încheiate. Regulile ca în backend: doar rezervări încheiate și neanulate, nota 1–5,
// comentariu de cel mult 500 de caractere.

type MockReview = { facilityId: string; bookingId: string | null; score: number; comment: string | null; createdAt: string; updatedAt: string };

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const mockReviews: MockReview[] = [
  { facilityId: facilityIds[1], bookingId: null, score: 5, comment: "Gazon bine întreținut, vestiare curate.", createdAt: daysAgo(2), updatedAt: daysAgo(2) },
  { facilityId: facilityIds[1], bookingId: null, score: 4, comment: "Nocturna e bună, dar ar trebui mai multe mingi.", createdAt: daysAgo(9), updatedAt: daysAgo(9) },
  { facilityId: facilityIds[2], bookingId: null, score: 4, comment: null, createdAt: daysAgo(4), updatedAt: daysAgo(4) },
  { facilityId: facilityIds[3], bookingId: null, score: 5, comment: "Apa la temperatură perfectă.", createdAt: daysAgo(6), updatedAt: daysAgo(6) },
  { facilityId: facilityIds[3], bookingId: null, score: 3, comment: "Aglomerat seara.", createdAt: daysAgo(12), updatedAt: daysAgo(12) },
];

function ratingSummary(facilityId: string) {
  const scores = mockReviews.filter((r) => r.facilityId === facilityId).map((r) => r.score);
  if (scores.length === 0) return { average: null, count: 0 };
  return { average: Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10, count: scores.length };
}

function ratingJson(review: MockReview) {
  return {
    bookingId: review.bookingId,
    facilityId: review.facilityId,
    score: review.score,
    comment: review.comment,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

function mockRatingsHandler(path: string, method: string, body?: unknown): unknown {
  const facilityMatch = path.match(/^\/facilities\/([^/?]+)\/ratings(?:\?(.*))?$/);
  if (facilityMatch && method === "GET") {
    const facilityId = findFacility(decodeURIComponent(facilityMatch[1])).id;
    const query = new URLSearchParams(facilityMatch[2] ?? "");
    const page = Math.max(1, Number(query.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize") ?? 20)));
    const items = mockReviews
      .filter((r) => r.facilityId === facilityId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      success: true,
      data: {
        summary: ratingSummary(facilityId),
        page,
        pageSize,
        totalItems: items.length,
        totalPages: Math.ceil(items.length / pageSize),
        items: items.slice((page - 1) * pageSize, page * pageSize).map((r) => ({ score: r.score, comment: r.comment, createdAt: r.createdAt })),
      },
    };
  }

  const bookingMatch = path.match(/^\/bookings\/([^/?]+)\/rating$/);
  if (!bookingMatch) return undefined;
  const booking = mockBookings.find((b) => b.id === decodeURIComponent(bookingMatch[1]));
  if (!booking) throw new ApiError("Rezervarea nu există.", 404, "NOT_FOUND");
  const existing = mockReviews.find((r) => r.bookingId === booking.id);
  if (method === "GET") {
    if (!existing) throw new ApiError("Rezervarea nu are încă o evaluare.", 404, "RATING_NOT_FOUND");
    return { success: true, data: ratingJson(existing) };
  }
  if (method === "DELETE") {
    if (!existing) throw new ApiError("Rezervarea nu are încă o evaluare.", 404, "RATING_NOT_FOUND");
    mockReviews.splice(mockReviews.indexOf(existing), 1);
    return { success: true, data: undefined };
  }
  if (method === "PUT") {
    if (booking.status === "cancelled") throw new ApiError("Rezervarea a fost anulată, deci nu poate fi evaluată.", 409, "BOOKING_CANCELLED");
    if (Date.parse(booking.endTime) > Date.now()) {
      throw new ApiError("Poți evalua facilitatea după ce rezervarea s-a încheiat.", 409, "BOOKING_NOT_FINISHED");
    }
    const payload = (body ?? {}) as { score?: unknown; comment?: unknown };
    const score = Number(payload.score);
    if (!Number.isInteger(score) || score < 1 || score > 5) throw new ApiError("Nota trebuie să fie între 1 și 5.", 400, "VALIDATION_ERROR");
    const comment = typeof payload.comment === "string" ? payload.comment.trim().slice(0, 500) || null : null;
    const now = new Date().toISOString();
    if (existing) Object.assign(existing, { score, comment, updatedAt: now });
    else mockReviews.push({ facilityId: booking.facility.id, bookingId: booking.id, score, comment, createdAt: now, updatedAt: now });
    return { success: true, data: ratingJson(existing ?? mockReviews[mockReviews.length - 1]) };
  }
  return undefined;
}


// ---------- Sesizările utilizatorului (doar în modul mock) ----------
// Ca în backend: descriere 10–1000 de caractere, rezervarea opțională (a ta, la aceeași
// facilitate), fotografia JPEG / PNG / WebP de cel mult 2 MB, doar cât timp sesizarea e nouă.
// Separat de sesizările din mock-ul de administrare (acolo apar ale altor utilizatori).

type MockUserReport = {
  id: string;
  number: number;
  facilityId: string;
  bookingId: string | null;
  description: string;
  status: "new" | "in_progress" | "resolved";
  photo: { bytes: Uint8Array<ArrayBuffer>; type: string } | null;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
};

const userReports: MockUserReport[] = [
  {
    id: "rep-u1",
    number: 41,
    facilityId: facilityIds[1],
    bookingId: null,
    description: "Plasa porții din stânga este ruptă în colțul de jos.",
    status: "resolved",
    photo: null,
    adminNote: "Mulțumim! Plasa a fost înlocuită joi dimineață.",
    createdAt: daysAgo(6),
    updatedAt: daysAgo(4),
    resolvedAt: daysAgo(4),
  },
  {
    id: "rep-u2",
    number: 47,
    facilityId: facilityIds[3],
    bookingId: null,
    description: "La dușurile de la vestiarul femei apa caldă se oprește după câteva minute.",
    status: "in_progress",
    photo: null,
    adminNote: "Am anunțat echipa tehnică; revenim până vineri.",
    createdAt: daysAgo(1),
    updatedAt: daysAgo(1),
    resolvedAt: null,
  },
];

function userReportJson(r: MockUserReport) {
  return {
    id: r.id,
    code: `SES-${r.number}`,
    facilityId: r.facilityId,
    facilityName: findFacility(r.facilityId).name,
    bookingId: r.bookingId,
    description: r.description,
    status: r.status,
    hasPhoto: r.photo !== null,
    adminNote: r.adminNote,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    resolvedAt: r.resolvedAt,
  };
}

/** Primii octeți ai fiecărui tip de imagine acceptat (ca verificarea din backend). */
const PHOTO_SIGNATURES: Record<string, (b: Uint8Array) => boolean> = {
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  "image/webp": (b) => String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP",
};

function mockReportsHandler(path: string, method: string, body?: unknown): unknown {
  const [route, queryString = ""] = path.split("?");
  if (route === "/facility-reports" && method === "GET") {
    const query = new URLSearchParams(queryString);
    const status = query.get("status");
    const page = Math.max(1, Number(query.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize") ?? 20)));
    const items = userReports.filter((r) => !status || r.status === status).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      success: true,
      data: {
        page,
        pageSize,
        totalItems: items.length,
        totalPages: Math.ceil(items.length / pageSize),
        items: items.slice((page - 1) * pageSize, page * pageSize).map(userReportJson),
      },
    };
  }
  if (route === "/facility-reports" && method === "POST") {
    const payload = (body ?? {}) as { facilityId?: string; bookingId?: string; description?: string };
    const facility = findFacility(String(payload.facilityId ?? ""));
    const description = String(payload.description ?? "").trim();
    if (description.length < 10 || description.length > 1000) {
      throw new ApiError("Descrierea are între 10 și 1000 de caractere.", 400, "VALIDATION_ERROR");
    }
    const recent = userReports.filter((r) => Date.parse(r.createdAt) > Date.now() - 86_400_000).length;
    if (recent >= 10) throw new ApiError("Ai trimis deja 10 sesizări în ultimele 24 de ore.", 429, "REPORT_LIMIT_REACHED");
    if (payload.bookingId && !mockBookings.some((b) => b.id === payload.bookingId && b.facility.id === facility.id)) {
      throw new ApiError("Rezervarea nu este a ta sau nu e la această facilitate.", 422, "INVALID_BOOKING");
    }
    const now = new Date().toISOString();
    const report: MockUserReport = {
      id: `rep-${randomId().slice(0, 8)}`,
      number: 100 + userReports.length,
      facilityId: facility.id,
      bookingId: payload.bookingId ?? null,
      description,
      status: "new",
      photo: null,
      adminNote: null,
      createdAt: now,
      updatedAt: now,
      resolvedAt: null,
    };
    userReports.push(report);
    return { success: true, data: userReportJson(report) };
  }
  const photoMatch = route.match(/^\/facility-reports\/([A-Za-z0-9_-]{1,64})\/photo$/);
  const report = photoMatch ? userReports.find((r) => r.id === photoMatch[1]) : undefined;
  if (photoMatch && !report) throw new ApiError("Sesizarea nu există.", 404, "NOT_FOUND");
  if (report && method === "PUT") {
    const { bytes, contentType } = (body ?? {}) as { bytes?: Uint8Array<ArrayBuffer>; contentType?: string };
    if (!bytes || !contentType || !PHOTO_SIGNATURES[contentType]) {
      throw new ApiError("Fotografia trebuie să fie JPEG, PNG sau WebP.", 415, "UNSUPPORTED_MEDIA_TYPE");
    }
    if (bytes.length > 2 * 1024 * 1024) throw new ApiError("Fotografia are cel mult 2 MB.", 413, "PHOTO_TOO_LARGE");
    if (!PHOTO_SIGNATURES[contentType](bytes)) throw new ApiError("Fișierul nu este imaginea declarată.", 422, "INVALID_PHOTO");
    if (report.status !== "new") throw new ApiError("Sesizarea nu mai poate fi modificată.", 409, "REPORT_NOT_EDITABLE");
    report.photo = { bytes, type: contentType };
    report.updatedAt = new Date().toISOString();
    return { success: true, data: userReportJson(report) };
  }
  if (report && method === "GET") {
    if (!report.photo) throw new ApiError("Sesizarea nu are fotografie.", 404, "NOT_FOUND");
    return { content: report.photo.bytes, filename: `sesizare-${report.number}`, type: report.photo.type };
  }
  throw new ApiError("Resursa nu există.", 404, "NOT_FOUND");
}
