export type Facility = {
  id: number;
  name: string;
  sport: string;
  amenities: string[];
  nextFree: string;
};

export type SlotStatus = "free" | "busy" | "class" | "maintenance";
export type BookingStatus = "upcoming" | "past" | "cancelled";

import type { BookingResponse } from "../api/bookings";

export type Booking = {
  id: string;
  facilityId: string;
  facilityName: string;
  date: string; // YYYY-MM-DD
  hour: number; // ora de start, slot de 60 min
  status: BookingStatus;
  code: string;
  campus?: string;
  usesIncludedQuota?: boolean;
  createdAt?: string;
  /** Rezervarea este ținută, dar încă neplătită (backend: `pending_payment`). */
  awaitingPayment?: boolean;
  /** Până când trebuie plătită; după aceea intervalul se eliberează. */
  paymentDueAt?: string | null;
  /** Rezervarea așa cum a venit de la server (pentru plata ei din „Programările mele”). */
  source?: BookingResponse;
};
