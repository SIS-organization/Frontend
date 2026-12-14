import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  cancelBooking as cancelBookingRequest,
  getMyBookings,
  getUserQuota,
  releaseEarly as releaseEarlyRequest,
  type BookingResponse,
  type UserQuota,
} from "../api/bookings";
import { getMyWaitlist, leaveWaitlist as leaveWaitlistRequest, type WaitlistEntry } from "../api/waitlist";
import type { Booking } from "../types";
import { BookingsContext, type BookingsContextValue } from "./useBookings";

function toLocalBooking(booking: BookingResponse): Booking {
  const start = new Date(booking.startTime);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Bucharest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(start);
  const dateParts = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Bucharest",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(start),
  );
  // O rezervare neplătită (`pending_payment`) ține intervalul, deci apare la „Urmează”,
  // cu eticheta „Așteaptă plata” (`awaitingPayment`).
  const status =
    booking.status === "completed"
      ? "past"
      : booking.status === "cancelled" || booking.status === "rejected"
        ? "cancelled"
        : "upcoming";

  return {
    id: booking.id,
    facilityId: booking.facility.id,
    facilityName: booking.facility.name,
    date: `${dateParts.year}-${dateParts.month}-${dateParts.day}`,
    hour,
    status,
    code: booking.code,
    campus: booking.facility.campus,
    usesIncludedQuota: booking.usesIncludedQuota,
    createdAt: booking.createdAt,
    awaitingPayment: booking.status === "pending_payment",
    paymentDueAt: booking.paymentDueAt ?? null,
    source: booking,
  };
}

export function BookingsProvider({ children }: { children: ReactNode }) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [quota, setQuota] = useState<UserQuota | null>(null);
  const [quotaError, setQuotaError] = useState(false);
  const [bookingsError, setBookingsError] = useState(false);
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>([]);

  const refreshQuota = useCallback(async () => {
    try {
      setQuota(await getUserQuota());
      setQuotaError(false);
    } catch {
      setQuotaError(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    getMyBookings({ scope: "all", pageSize: 100 })
      .then((response) => {
        if (active) {
          setBookings(response.items.map(toLocalBooking));
          setBookingsError(false);
        }
      })
      .catch(() => {
        if (active) setBookingsError(true);
      });
    // Lista de așteptare e opțională în pagină: dacă nu se încarcă, cardul nu apare.
    getMyWaitlist()
      .then((entries) => {
        if (active) setWaitlist(entries.filter((entry) => entry.status === "active" || entry.status === "offered"));
      })
      .catch(() => undefined);
    getUserQuota()
      .then((result) => {
        if (active) {
          setQuota(result);
          setQuotaError(false);
        }
      })
      .catch(() => {
        if (active) setQuotaError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  /**
   * Rezervarea tocmai creată intră imediat în listă, iar cota se recitește (o
   * rezervare inclusă scade din cele 4 pe lună). Fără asta, „Programările mele”
   * ar arăta rezervarea abia după o reîncărcare a paginii, pentru că lista se
   * încarcă o singură dată, la autentificare.
   */
  const addBooking = (booking: BookingResponse) => {
    const added = toLocalBooking(booking);
    setBookings((current) => [added, ...current.filter((item) => item.id !== added.id)]);
    void refreshQuota();
  };

  const cancelBooking = async (id: string) => {
    const result = await cancelBookingRequest(id);
    setBookings((current) =>
      current.map((booking) =>
        booking.id === id ? toLocalBooking(result.booking) : booking,
      ),
    );
    if (result.quotaRestored) void refreshQuota();
    return { quotaRefunded: result.quotaRestored };
  };

  const releaseEarly = async (id: string) => {
    const booking = await releaseEarlyRequest(id);
    setBookings((current) =>
      current.map((item) => (item.id === id ? toLocalBooking(booking) : item)),
    );
  };

  const leaveWaitlist = async (id: string) => {
    await leaveWaitlistRequest(id);
    setWaitlist((current) => current.filter((entry) => entry.id !== id));
  };

  return (
    <BookingsContext.Provider
      value={
        {
          bookings,
          addBooking,
          cancelBooking,
          releaseEarly,
          quota,
          quotaError,
          bookingsError,
          waitlist,
          leaveWaitlist,
        } satisfies BookingsContextValue
      }
    >
      {children}
    </BookingsContext.Provider>
  );
}
