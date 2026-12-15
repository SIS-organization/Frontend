// Facilitățile în modul mock — o singură sursă pentru catalog (apiMock), plăți
// (paymentsMock) și administrare (adminMock).
//
// Ține, pentru fiecare facilitate, câmpurile pe care backend-ul le păstrează în
// tabelul `facilities` (KAN-82): nume, descriere, campus, imagine, sporturi, dotări,
// program, capacitate, prețuri și dacă mai este activă. Modificările făcute din
// „Administrare · Facilități” rămân cât timp pagina e deschisă; la reîncărcare,
// totul revine la cele 4 facilități inițiale.
//
// Modulul nu importă celelalte mock-uri, ca să nu apară importuri circulare.

import type { AmenityCode, SportCode } from "../api/facilities";

/** Id-urile (UUID) facilităților inițiale, după numărul lor din `data.ts` (1–4). */
export const facilityIds: Record<number, string> = {
  1: "e0b1cdd4-d6fd-49ef-a7bd-2be2c33a5b11",
  2: "e0b1cdd4-d6fd-49ef-a7bd-2be2c33a5b12",
  3: "e0b1cdd4-d6fd-49ef-a7bd-2be2c33a5b13",
  4: "e0b1cdd4-d6fd-49ef-a7bd-2be2c33a5b14",
};

/** Etichetele sporturilor, ca în `app/services/facility_catalog.py` din backend. */
export const SPORT_LABELS: Record<SportCode, string> = {
  football: "Fotbal",
  fitness: "Fitness",
  swimming: "Înot",
  basketball: "Baschet",
  volleyball: "Volei",
  tennis: "Tenis",
};

/** Etichetele dotărilor, ca în backend. */
export const AMENITY_LABELS: Record<AmenityCode, string> = {
  changing_rooms: "Vestiare",
  showers: "Dușuri",
  floodlights: "Nocturnă",
  accessibility: "Accesibilitate",
  cardio: "Aparate cardio",
  weights: "Greutăți",
  swim_lanes: "Culoare de înot",
  bleachers: "Tribune",
  sports_flooring: "Parchet sportiv",
};

export type StoredFacility = {
  /** Id-ul din API (UUID la cele inițiale, „f-…” la cele adăugate). */
  id: string;
  /** Numărul din `data.ts` (1–4) la facilitățile inițiale; `null` la cele adăugate din administrare. */
  number: number | null;
  name: string;
  /** Descrierea scrisă de administrator; `null` = textul implicit din sporturi și dotări. */
  description: string | null;
  campus: string;
  /** Adresa imaginii; `null` = imaginea inclusă în aplicație (doar la cele inițiale). */
  imageUrl: string | null;
  sports: SportCode[];
  amenities: AmenityCode[];
  /** Ore fixe, „HH:00”. */
  openingTime: string;
  closingTime: string;
  /** Rezervări simultane (bazinul: 4 culoare). */
  capacity: number;
  /** Prețurile unui interval de 60 de minute, în lei. */
  fullPrice: number;
  reducedPrice: number;
  /** `false` după „Dezactivează” (soft delete, ca în backend). */
  active: boolean;
};

export const DEFAULT_CAMPUS = "Campus USV";

/** Cele 4 facilități inițiale (aceleași nume și dotări ca în `data.ts`; prețurile mock-ului de plăți). */
function seed(): StoredFacility[] {
  const base = { description: null, campus: DEFAULT_CAMPUS, imageUrl: null, openingTime: "08:00", closingTime: "21:00", active: true };
  return [
    { ...base, id: facilityIds[1], number: 1, name: "Teren de fotbal", sports: ["football"], amenities: ["changing_rooms", "floodlights"], capacity: 1, fullPrice: 40, reducedPrice: 15 },
    { ...base, id: facilityIds[2], number: 2, name: "Sală fitness", sports: ["fitness"], amenities: ["changing_rooms", "showers"], capacity: 1, fullPrice: 25, reducedPrice: 10 },
    { ...base, id: facilityIds[3], number: 3, name: "Bazin de înot", sports: ["swimming"], amenities: ["changing_rooms", "showers", "accessibility"], capacity: 4, fullPrice: 30, reducedPrice: 12 },
    { ...base, id: facilityIds[4], number: 4, name: "Sală de sport", sports: ["basketball", "volleyball"], amenities: ["changing_rooms", "accessibility"], capacity: 1, fullPrice: 35, reducedPrice: 15 },
  ];
}

const store: StoredFacility[] = seed();
let counter = 100;

/** Toate facilitățile (și cele dezactivate), în ordinea adăugării — ca `list_all()` din backend. */
export function allFacilities(): readonly StoredFacility[] {
  return store;
}

/** Facilitatea cu acest id din API, dacă există. */
export function storedFacility(id: string): StoredFacility | undefined {
  return store.find((f) => f.id === id);
}

/** Facilitatea inițială cu acest număr din `data.ts` (1–4). */
export function storedByNumber(number: number): StoredFacility | undefined {
  return store.find((f) => f.number === number);
}

/** Adaugă o facilitate nouă (activă) și o întoarce; id-ul îl alege „serverul”. */
export function addFacility(values: Omit<StoredFacility, "id" | "number" | "active">): StoredFacility {
  counter += 1;
  const created: StoredFacility = { ...values, id: `f-${counter}`, number: null, active: true };
  store.push(created);
  return created;
}

/** Înlocuiește câmpurile unei facilități (id-ul, numărul și starea rămân). */
export function replaceFacility(id: string, values: Omit<StoredFacility, "id" | "number" | "active">): StoredFacility {
  const current = storedFacility(id);
  if (!current) throw new Error(`Facility not found: ${id}`);
  Object.assign(current, values);
  return current;
}

/** Dezactivează facilitatea (rămâne în listă și în istoric). */
export function deactivateFacility(id: string) {
  const current = storedFacility(id);
  if (current) current.active = false;
}

/** Descrierea afișată: cea scrisă de administrator sau „Fotbal · Vestiare · Nocturnă”. */
export function shownDescription(f: StoredFacility): string {
  if (f.description) return f.description;
  return [...f.sports.map((s) => SPORT_LABELS[s]), ...f.amenities.map((a) => AMENITY_LABELS[a])].join(" · ");
}
