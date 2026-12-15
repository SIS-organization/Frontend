import { apiRequest } from "./client";
import type { TimeSlot } from "./facilities";

// Datele publice ale catalogului, după contractul backend-ului:
//   GET /sports, GET /amenities – filtrele din catalog (cod + nume afișat);
//   GET /rules                  – regulamentul din „Ajutor și regulament”;
//   GET /facilities/{id}/next-free-slots?limit= – următoarele intervale pe care le poți rezerva.
// Textele vin de la server și se afișează doar ca text simplu.

export type CatalogOption = { code: string; label: string };

export type Rules = {
  version: string;
  rules: Array<{ code: string; title: string; description: string }>;
  parameters: {
    slotDurationMinutes: number;
    monthlyIncludedBookings: number;
    paymentTimeoutMinutes: number;
    currency: string;
    minCancellationNoticeHours: number;
    reminderLeadHours: number;
    timezone: string;
  } | null;
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const text = (value: unknown, max = 2000) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const positive = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);

/** O listă de opțiuni {code, label}; codul acceptă doar litere mici, cifre și „_”. */
function parseOptions(raw: unknown): CatalogOption[] {
  return (Array.isArray(raw) ? raw : [])
    .filter(isObject)
    .map((item) => ({ code: text(item.code, 40), label: text(item.label, 80) }))
    .filter((item) => /^[a-z0-9_]{1,40}$/.test(item.code) && item.label !== "");
}

export async function getSports(signal?: AbortSignal): Promise<CatalogOption[]> {
  return parseOptions(await apiRequest<unknown>("/sports", "GET", undefined, {}, { signal }));
}

export async function getAmenities(signal?: AbortSignal): Promise<CatalogOption[]> {
  return parseOptions(await apiRequest<unknown>("/amenities", "GET", undefined, {}, { signal }));
}

/** Regulamentul; regulile fără titlu sau descriere sunt ignorate, parametrii lipsă → null. */
export async function getRules(signal?: AbortSignal): Promise<Rules> {
  const raw = await apiRequest<unknown>("/rules", "GET", undefined, {}, { signal });
  const data = isObject(raw) ? raw : {};
  const rules = (Array.isArray(data.rules) ? data.rules : [])
    .filter(isObject)
    .map((rule) => ({ code: text(rule.code, 20), title: text(rule.title, 200), description: text(rule.description) }))
    .filter((rule) => rule.title && rule.description);
  const p = isObject(data.parameters) ? data.parameters : null;
  const values = p && {
    slotDurationMinutes: positive(p.slotDurationMinutes),
    monthlyIncludedBookings: positive(p.monthlyIncludedBookings),
    paymentTimeoutMinutes: positive(p.paymentTimeoutMinutes),
    minCancellationNoticeHours: positive(p.minCancellationNoticeHours),
    reminderLeadHours: positive(p.reminderLeadHours),
  };
  const complete = values && Object.values(values).every((v) => v !== null);
  return {
    version: text(data.version, 40),
    rules,
    parameters:
      complete && values && p
        ? {
            slotDurationMinutes: values.slotDurationMinutes as number,
            monthlyIncludedBookings: values.monthlyIncludedBookings as number,
            paymentTimeoutMinutes: values.paymentTimeoutMinutes as number,
            minCancellationNoticeHours: values.minCancellationNoticeHours as number,
            reminderLeadHours: values.reminderLeadHours as number,
            currency: text(p.currency, 10) || "RON",
            timezone: text(p.timezone, 60) || "Europe/Bucharest",
          }
        : null,
  };
}

/** Următoarele intervale libere ale facilității pentru utilizatorul curent (cel mult 20). */
export async function getNextFreeSlots(facilityId: string, limit = 5, signal?: AbortSignal): Promise<TimeSlot[]> {
  const raw = await apiRequest<unknown>(
    `/facilities/${encodeURIComponent(facilityId)}/next-free-slots?limit=${limit}`,
    "GET",
    undefined,
    {},
    { signal },
  );
  return (Array.isArray(raw) ? raw : [])
    .filter(isObject)
    .map((slot) => ({ startTime: text(slot.startTime, 40), endTime: text(slot.endTime, 40) }))
    .filter((slot) => !Number.isNaN(Date.parse(slot.startTime)) && !Number.isNaN(Date.parse(slot.endTime)));
}
