import { createContext, useContext } from "react";
import type { Booking } from "../types";
import type { BookingResponse, UserQuota } from "../api/bookings";
import type { JoinWaitlistInput, WaitlistEntry } from "../api/waitlist";

export type BookingsContextValue = {
  bookings: Booking[];
  /** Adaugă în listă o rezervare tocmai făcută (ca „Programările mele” s-o arate imediat). */
  addBooking: (booking: BookingResponse) => void;
  cancelBooking: (id: string) => Promise<{ quotaRefunded: boolean }>;
  releaseEarly: (id: string) => Promise<void>;
  /** Mută rezervarea în alt interval liber al aceleiași facilități (PATCH /bookings/{id}). */
  rescheduleBooking: (id: string, slot: { startTime: string; endTime: string }) => Promise<BookingResponse>;
  quota: UserQuota | null;
  quotaError: boolean;
  bookingsError: boolean;
  waitlist: WaitlistEntry[];
  leaveWaitlist: (id: string) => Promise<void>;
  /** Înscrierea pe un interval ocupat (POST /waitlist). */
  joinWaitlist: (input: JoinWaitlistInput) => Promise<WaitlistEntry>;
  /** Acceptă oferta primită; întoarce rezervarea nouă (sau cea mutată). */
  acceptOffer: (id: string) => Promise<BookingResponse>;
  /** Refuză oferta („Păstrez ora”). */
  declineOffer: (id: string) => Promise<void>;
  /** Recitește lista de așteptare (ex. după o notificare cu o ofertă nouă). */
  refreshWaitlist: () => Promise<void>;
};

export const BookingsContext = createContext<BookingsContextValue | null>(null);

export function useBookings(): BookingsContextValue {
  const context = useContext(BookingsContext);
  if (!context) {
    throw new Error("useBookings trebuie folosit în BookingsProvider");
  }
  return context;
}
