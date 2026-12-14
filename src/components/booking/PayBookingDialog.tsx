import { useState } from "react";
import { getBookingDetails, type BookingResponse } from "../../api/bookings";
import Modal from "../common/Modal";
import BookingCheckout from "./BookingCheckout";

type Props = {
  /** Rezervarea neplătită de plătit (null = fereastra închisă). */
  booking: BookingResponse | null;
  /** Rezervarea actualizată (plătită sau anulată între timp) intră în listă. */
  onUpdated: (booking: BookingResponse) => void;
  onClose: () => void;
};

/** Ziua (YYYY-MM-DD) în ora campusului, pentru antetul ferestrei de plată. */
function campusDate(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Bucharest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const value = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${value.year}-${value.month}-${value.day}`;
}

/**
 * Plata unei rezervări făcute, dar neplătite („Așteaptă plata” în „Programările mele”).
 * Folosește aceeași fereastră de plată ca la rezervare (`BookingCheckout`), pornită
 * direct cu rezervarea existentă.
 */
export default function PayBookingDialog({ booking, onUpdated, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const close = () => {
    if (busy) return; // cât timp plata e în curs, fereastra rămâne deschisă
    setDone(false);
    onClose();
  };

  // Plata a expirat între timp: rezervarea a fost anulată de server; o recitim ca
  // lista să nu mai arate „Așteaptă plata”.
  const reload = () => {
    if (!booking) return;
    getBookingDetails(booking.id)
      .then(onUpdated)
      .catch(() => undefined);
  };

  return (
    <Modal open={booking !== null} onClose={close} title={done ? "Rezervare confirmată" : "Plătește rezervarea"}>
      {booking && (
        <BookingCheckout
          key={booking.id}
          existingBooking={booking}
          facility={{ id: booking.facility.id, name: booking.facility.name }}
          slot={{ date: campusDate(booking.startTime), startTime: booking.startTime, endTime: booking.endTime }}
          timezone="Europe/Bucharest"
          onBusyChange={setBusy}
          onBooked={() => undefined}
          onSlotUnavailable={reload}
          onPaid={onUpdated}
          onDone={() => setDone(true)}
          onClose={close}
        />
      )}
    </Modal>
  );
}
