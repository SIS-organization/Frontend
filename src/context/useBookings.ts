import { createContext, useContext } from "react";
import type { Booking } from "../types";
import type { BookingResponse, UserQuota } from "../api/bookings";
import type { WaitlistEntry } from "../api/waitlist";

export type BookingsContextValue = {
  bookings: Booking[];
  /** Adaugă în listă o rezervare tocmai făcută (ca „Programările mele” s-o arate imediat). */
  addBooking: (booking: BookingResponse) => void;
  cancelBooking: (id: string) => Promise<{ quotaRefunded: boolean }>;
  releaseEarly: (id: string) => Promise<void>;
  quota: UserQuota | null;
  quotaError: boolean;
  bookingsError: boolean;
  waitlist: WaitlistEntry[];
  leaveWaitlist: (id: string) => Promise<void>;
};

export const BookingsContext = createContext<BookingsContextValue | null>(null);

export function useBookings(): BookingsContextValue {
  const context = useContext(BookingsContext);
  if (!context) {
    throw new Error("useBookings trebuie folosit în BookingsProvider");
  }
  return context;
}
