import { apiRequest } from "./client";

// Centrul de notificări al utilizatorului (KAN-53), după contractul backend-ului:
//   GET  /notifications?tab=&page=&pageSize=   – lista, cele mai noi primele, plus `unreadCount`
//   GET  /notifications/unread-count           – insigna clopoțelului
//   PATCH /notifications/{id} {read}           – citită / necitită
//   POST /notifications/read-all               – toate citite
// Răspunsurile sunt verificate câmp cu câmp: textele vin de la server și se afișează
// doar ca text simplu (React), iar acțiunile se transformă în rute ale aplicației numai
// dacă au forma așteptată.

/** Taburile din panou (scurtături ale backend-ului peste categorie și stare). */
export type NotificationTab = "all" | "unread" | "bookings" | "waitlist" | "campus_incidents";

export type NotificationCategory =
  | "booking_confirmation"
  | "reminder"
  | "cancellation"
  | "waitlist_offer"
  | "university_activity"
  | "maintenance"
  | "incident_urgent"
  | "reopening"
  | "payment_receipt"
  | "payment_refund"
  | "payment_expired"
  | "report_update";

export type TimeSlot = { startTime: string; endTime: string };

/** Butonul din card, deja tradus într-o acțiune a aplicației. */
export type NotificationAction =
  | { type: "accept_waitlist_offer"; label: string; waitlistEntryId: string }
  | { type: "quick_cancel"; label: string; token: string }
  | { type: "open_booking"; label: string; bookingId: string };

export type NotificationOffer = {
  /** Rezervarea actuală, când oferta este o mutare. */
  current: TimeSlot | null;
  /** Intervalul eliberat, oferit utilizatorului. */
  alternative: TimeSlot;
  /** True = acceptarea mută rezervarea actuală (nu adaugă una nouă). */
  replacesNotAdds: boolean;
  offerExpiresAt: string | null;
};

export type UserNotification = {
  id: string;
  category: NotificationCategory | string;
  urgent: boolean;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
  bookingId: string | null;
  waitlistEntryId: string | null;
  action: NotificationAction | null;
  offer: NotificationOffer | null;
};

export type NotificationsPage = {
  items: UserNotification[];
  unreadCount: number;
  page: number;
  totalPages: number;
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const text = (value: unknown, max = 2000) => (typeof value === "string" ? value.slice(0, max) : "");
/** Un id (numeric la backend, text în mock): doar caractere sigure într-o adresă. */
const identifier = (value: unknown): string | null => {
  const raw = typeof value === "number" && Number.isInteger(value) ? String(value) : value;
  return typeof raw === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw) ? raw : null;
};
const isoDate = (value: unknown): string | null =>
  typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
const count = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0);

function parseSlot(raw: unknown): TimeSlot | null {
  if (!isObject(raw)) return null;
  const startTime = isoDate(raw.startTime);
  const endTime = isoDate(raw.endTime);
  return startTime && endTime ? { startTime, endTime } : null;
}

/**
 * Acțiunea serverului (`href` este o cale din API) devine o acțiune a aplicației:
 *   /waitlist/{id}/accept          → acceptarea ofertei
 *   /bookings/quick-cancel/{token} → pagina de anulare rapidă
 *   /bookings/{id}                 → detaliile rezervării în „Programările mele”
 * Orice altă formă (sau `open_admin_page`) este ignorată: cardul rămâne fără buton.
 */
function parseAction(raw: unknown): NotificationAction | null {
  if (!isObject(raw)) return null;
  const label = text(raw.label, 120);
  const href = text(raw.href, 2000);
  if (!label) return null;
  if (raw.type === "accept_waitlist_offer") {
    const id = identifier(/^\/waitlist\/([^/]+)\/accept$/.exec(href)?.[1]);
    return id ? { type: "accept_waitlist_offer", label, waitlistEntryId: id } : null;
  }
  if (raw.type === "quick_cancel") {
    // Tokenul este un JWT (litere, cifre, „-”, „_” și „.”).
    const token = /^\/bookings\/quick-cancel\/([A-Za-z0-9._-]{10,1500})$/.exec(href)?.[1];
    return token ? { type: "quick_cancel", label, token } : null;
  }
  if (raw.type === "open_booking") {
    const id = identifier(/^\/bookings\/([^/]+)$/.exec(href)?.[1]);
    return id ? { type: "open_booking", label, bookingId: id } : null;
  }
  return null;
}

function parseOffer(raw: unknown): NotificationOffer | null {
  if (!isObject(raw)) return null;
  const alternative = parseSlot(raw.alternative);
  if (!alternative) return null;
  return {
    current: parseSlot(raw.current),
    alternative,
    replacesNotAdds: raw.replacesNotAdds === true,
    offerExpiresAt: isoDate(raw.offerExpiresAt),
  };
}

function parseNotification(raw: unknown): UserNotification | null {
  if (!isObject(raw)) return null;
  const id = identifier(raw.id);
  const createdAt = isoDate(raw.createdAt);
  if (!id || !createdAt) return null;
  const related = isObject(raw.related) ? raw.related : {};
  return {
    id,
    category: text(raw.category, 40),
    urgent: raw.priority === "urgent",
    title: text(raw.title, 300),
    body: text(raw.body),
    read: raw.read === true,
    createdAt,
    bookingId: identifier(related.bookingId),
    waitlistEntryId: identifier(related.waitlistEntryId),
    action: parseAction(raw.action),
    offer: parseOffer(raw.offer),
  };
}

export async function getNotifications(
  tab: NotificationTab,
  page = 1,
  signal?: AbortSignal,
): Promise<NotificationsPage> {
  const query = new URLSearchParams({ tab, page: String(page), pageSize: "10" });
  const raw = await apiRequest<unknown>(`/notifications?${query}`, "GET", undefined, {}, { signal });
  const data = isObject(raw) ? raw : {};
  return {
    items: (Array.isArray(data.items) ? data.items : [])
      .map(parseNotification)
      .filter((n): n is UserNotification => n !== null),
    unreadCount: count(data.unreadCount),
    page: Math.max(1, count(data.page)),
    totalPages: count(data.totalPages),
  };
}

export async function getUnreadCount(signal?: AbortSignal): Promise<number> {
  const raw = await apiRequest<unknown>("/notifications/unread-count", "GET", undefined, {}, { signal });
  return isObject(raw) ? count(raw.unreadCount) : 0;
}

export async function setNotificationRead(id: string, read: boolean): Promise<void> {
  await apiRequest<unknown>(`/notifications/${encodeURIComponent(id)}`, "PATCH", { read });
}

export async function markAllRead(): Promise<void> {
  await apiRequest<void>("/notifications/read-all", "POST");
}

// ---------------------------------------------------------------------------
// Preferințele de notificare (KAN-53): GET / PUT /users/me/notification-preferences.
// Aplicația folosește doar două canale: „În aplicație” (mereu pornit, păstrează
// istoricul) și „E-mail” (pornit / oprit general și pe fiecare categorie). Alte
// canale din răspunsul serverului sunt ignorate și nu se trimit niciodată.
// ---------------------------------------------------------------------------

/** Categoria care pleacă mereu pe e-mail (serverul refuză oprirea: URGENT_CHANNEL_REQUIRED). */
export const URGENT_CATEGORY = "incident_urgent";

export type NotificationPreferences = {
  /** E-mailul pornit general. */
  emailEnabled: boolean;
  /** Adresa la care pleacă e-mailurile (afișată doar ca informație). */
  emailAddress: string;
  /** Categoriile, în ordinea serverului, și dacă vin și pe e-mail. */
  categories: Array<{ category: string; email: boolean }>;
};

function parsePreferences(raw: unknown): NotificationPreferences {
  const data = isObject(raw) ? raw : {};
  const channels = isObject(data.channels) ? data.channels : {};
  const email = isObject(channels.email) ? channels.email : {};
  const categories = (Array.isArray(data.categories) ? data.categories : [])
    .filter(isObject)
    .map((row) => ({
      category: text(row.category, 40),
      email: Array.isArray(row.channels) && row.channels.includes("email"),
    }))
    .filter((row) => /^[a-z_]{1,40}$/.test(row.category));
  return { emailEnabled: email.enabled !== false, emailAddress: text(email.address, 320), categories };
}

export async function getNotificationPreferences(signal?: AbortSignal): Promise<NotificationPreferences> {
  return parsePreferences(
    await apiRequest<unknown>("/users/me/notification-preferences", "GET", undefined, {}, { signal }),
  );
}

/**
 * Salvează comutatorul de e-mail și toate categoriile. Fiecare categorie are mereu
 * `in_app`; `email` doar dacă e bifată (incidentele urgente îl păstrează oricum).
 */
export async function saveNotificationPreferences(preferences: NotificationPreferences): Promise<NotificationPreferences> {
  const body = {
    channels: { email: { enabled: preferences.emailEnabled } },
    categories: preferences.categories.map((row) => ({
      category: row.category,
      channels: row.email || row.category === URGENT_CATEGORY ? ["in_app", "email"] : ["in_app"],
    })),
  };
  return parsePreferences(await apiRequest<unknown>("/users/me/notification-preferences", "PUT", body));
}
