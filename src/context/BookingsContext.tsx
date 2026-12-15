import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  cancelBooking as cancelBookingRequest,
  getMyBookings,
  getUserQuota,
  releaseEarly as releaseEarlyRequest,
  rescheduleBooking as rescheduleBookingRequest,
  type BookingResponse,
  type UserQuota,
} from "../api/bookings";
import {
  acceptWaitlistOffer,
  declineWaitlistOffer,
  getMyWaitlist,
  isOpenEntry,
  joinWaitlist as joinWaitlistRequest,
  leaveWaitlist as leaveWaitlistRequest,
  type JoinWaitlistInput,
  type WaitlistEntry,
} from "../api/waitlist";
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

/** Intrările deschise, cu ofertele primite primele (ele cer un răspuns), apoi după interval. */
function openEntries(entries: WaitlistEntry[]): WaitlistEntry[] {
  return entries
    .filter(isOpenEntry)
    .sort(
      (a, b) =>
        Number(b.status === "offered") - Number(a.status === "offered") || a.startTime.localeCompare(b.startTime),
    );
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

  /** Recitește rezervările (ex. după o mutare din lista de așteptare, care anulează rezervarea veche). */
  const refreshBookings = useCallback(async () => {
    try {
      const response = await getMyBookings({ scope: "all", pageSize: 100 });
      setBookings(response.items.map(toLocalBooking));
      setBookingsError(false);
    } catch {
      setBookingsError(true);
    }
  }, []);

  /** Recitește lista de așteptare (pozițiile și ofertele se schimbă pe server). */
  const refreshWaitlist = useCallback(async () => {
    try {
      setWaitlist(openEntries(await getMyWaitlist()));
    } catch {
      // Lista de așteptare e opțională în pagină: rămâne cea de dinainte.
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
        if (active) setWaitlist(openEntries(entries));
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

  /** Mută rezervarea în alt interval; rezervarea mutată îi ia locul în listă. */
  const rescheduleBooking = async (id: string, slot: { startTime: string; endTime: string }) => {
    const booking = await rescheduleBookingRequest(id, slot);
    setBookings((current) => current.map((item) => (item.id === id ? toLocalBooking(booking) : item)));
    return booking;
  };

  const leaveWaitlist = async (id: string) => {
    await leaveWaitlistRequest(id);
    setWaitlist((current) => current.filter((entry) => entry.id !== id));
  };

  /** Înscrierea pe un interval ocupat; intrarea nouă apare imediat în „Programările mele”. */
  const joinWaitlist = async (input: JoinWaitlistInput) => {
    const entry = await joinWaitlistRequest(input);
    setWaitlist((current) => openEntries([entry, ...current.filter((item) => item.id !== entry.id)]));
    return entry;
  };

  /**
   * Acceptă oferta. La o mutare, serverul anulează rezervarea veche, deci lista de
   * rezervări se recitește; cota se recitește și ea (o rezervare nouă poate folosi cota).
   * La orice eroare (interval luat între timp, ofertă expirată) se recitește lista de
   * așteptare, ca intrarea să arate starea reală, apoi eroarea ajunge la card.
   */
  const acceptOffer = async (id: string) => {
    try {
      const booking = await acceptWaitlistOffer(id);
      addBooking(booking);
      setWaitlist((current) => current.filter((entry) => entry.id !== id));
      void refreshBookings();
      void refreshWaitlist();
      return booking;
    } catch (error) {
      void refreshWaitlist();
      throw error;
    }
  };

  /** Refuză oferta („Păstrez ora”): intrarea se închide, locul trece la următorul. */
  const declineOffer = async (id: string) => {
    try {
      await declineWaitlistOffer(id);
      setWaitlist((current) => current.filter((entry) => entry.id !== id));
    } catch (error) {
      void refreshWaitlist();
      throw error;
    }
  };

  return (
    <BookingsContext.Provider
      value={
        {
          bookings,
          addBooking,
          cancelBooking,
          releaseEarly,
          rescheduleBooking,
          quota,
          quotaError,
          bookingsError,
          waitlist,
          leaveWaitlist,
          joinWaitlist,
          acceptOffer,
          declineOffer,
          refreshWaitlist,
        } satisfies BookingsContextValue
      }
    >
      {children}
    </BookingsContext.Provider>
  );
}
