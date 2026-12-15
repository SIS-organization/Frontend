import { useEffect, useState } from "react";
import Modal from "../common/Modal";
import TimeGrid, { TimeGridLegend } from "./TimeGrid";
import { ApiError } from "../../api/client";
import { getFacilityAvailability, type DayAvailability, type SlotCell } from "../../api/facilities";
import { useBookings } from "../../context/useBookings";
import { useNow } from "../../hooks/useNow";
import type { Booking } from "../../types";
import { formatDate, hourLabel, toISO } from "../../utils/dates";

// Fereastra „Mută rezervarea” din „Programările mele” (PATCH /bookings/{id}):
// calendarul săptămânal al aceleiași facilități, în care se poate alege doar un
// interval liber. Rezervarea își păstrează codul, prețul, plata și cota; ora veche
// se eliberează și o primește primul de pe lista de așteptare.

type Props = {
  booking: Booking | null;
  onClose: () => void;
  /** Mutarea a reușit: pagina afișează mesajul. */
  onMoved: (text: string) => void;
};

const TIMEZONE = "Europe/Bucharest";

const clock = (iso: string) =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** Lunea săptămânii care conține ziua dată (YYYY-MM-DD), la miezul nopții local. */
function mondayOf(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(y, m - 1, d);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

/** Doar intervalele libere și rezervabile se pot alege (nu cele ocupate, blocate sau trecute). */
const freeSlot = (slot: SlotCell) => slot.status === "free" && slot.bookable !== false;

/** Mesajul pentru erorile mutării; restul păstrează textul serverului. */
function moveErrorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : undefined;
  if (code === "MODIFICATION_WINDOW_EXPIRED")
    return "Rezervarea începe în mai puțin de 2 ore, deci nu mai poate fi mutată.";
  if (code === "INVALID_BOOKING_STATE") return "Rezervarea nu mai este activă, deci nu poate fi mutată.";
  if (code === "SLOT_ALREADY_BOOKED" || code === "SLOT_UNAVAILABLE")
    return "Intervalul ales a fost ocupat între timp. Alege altul.";
  if (code === "USER_ALREADY_BOOKED") return "Ai deja o rezervare în intervalul ales.";
  if (code === "FACILITY_UNDER_MAINTENANCE") return "Facilitatea este în mentenanță în intervalul ales.";
  if (code === "SLOT_BLOCKED_BY_UNIVERSITY_ACTIVITY") return "Intervalul ales este ocupat de o activitate USV.";
  if (code === "OUTSIDE_OPENING_HOURS") return "Intervalul ales este în afara programului facilității.";
  return error instanceof Error && error.message ? error.message : "Rezervarea nu a putut fi mutată. Încearcă din nou.";
}

export default function RescheduleDialog({ booking, onClose, onMoved }: Props) {
  const { rescheduleBooking } = useBookings();
  const now = useNow(60_000);
  // Săptămâna afișată: pornește de la săptămâna rezervării.
  const [week, setWeek] = useState<{ bookingId: string; monday: Date } | null>(null);
  const [load, setLoad] = useState<{ key: string; days: DayAvailability[]; error: string | null } | null>(null);
  const [picked, setPicked] = useState<{ bookingId: string; date: string; slot: SlotCell } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const monday = booking ? (week?.bookingId === booking.id ? week.monday : mondayOf(booking.date)) : null;
  const from = monday ? toISO(monday) : "";
  const to = monday ? toISO(addDays(monday, 6)) : "";
  const key = booking ? JSON.stringify([booking.facilityId, from, to, version]) : "";
  const choice = booking && picked?.bookingId === booking.id ? picked : null;
  // Nu se poate merge înaintea săptămânii curente.
  const thisMonday = mondayOf(toISO(now));

  useEffect(() => {
    if (!booking) return;
    let active = true;
    getFacilityAvailability(booking.facilityId, from, to)
      .then((result) => {
        if (active) setLoad({ key, days: result.days, error: null });
      })
      .catch((err: unknown) => {
        if (active) setLoad({ key, days: [], error: err instanceof Error ? err.message : "Calendarul nu a putut fi încărcat." });
      });
    return () => {
      active = false;
    };
  }, [booking, from, to, key]);

  const days = load?.key === key ? load.days : null;
  const loadError = load?.key === key ? load.error : null;

  const close = () => {
    if (busy) return;
    setPicked(null);
    setWeek(null);
    setError(null);
    onClose();
  };

  const changeWeek = (delta: number) => {
    if (!booking || !monday) return;
    setWeek({ bookingId: booking.id, monday: addDays(monday, delta * 7) });
    setPicked(null);
    setError(null);
  };

  const confirm = async () => {
    if (!booking || !choice || busy) return;
    setBusy(true);
    setError(null);
    try {
      const moved = await rescheduleBooking(booking.id, { startTime: choice.slot.startTime, endTime: choice.slot.endTime });
      onMoved(
        `Rezervarea ${moved.code} a fost mutată: ${booking.facilityName}, ${formatDate(choice.date)}, ${clock(moved.startTime)}–${clock(moved.endTime)}. Ora veche s-a eliberat.`,
      );
      setPicked(null);
      setWeek(null);
      onClose();
    } catch (err) {
      setError(moveErrorText(err));
      // Calendarul se recitește: intervalul ales poate să nu mai fie liber.
      setPicked(null);
      setVersion((v) => v + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={booking !== null} onClose={close} title="Mută rezervarea" size="lg">
      {booking && monday && (
        <>
          <p className="text-[13px] text-muted">
            {booking.facilityName} · acum: <span className="font-semibold text-heading">{formatDate(booking.date)}, {hourLabel(booking.hour)}–{hourLabel(booking.hour + 1)}</span>.
            Alege un interval liber la aceeași facilitate. Codul, prețul, plata și cota rămân aceleași.
          </p>

          <div className="mt-4 flex items-center justify-between gap-2">
            <p className="text-[13px] font-medium text-heading">
              {formatDate(from)} – {formatDate(to)}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                aria-label="Săptămâna anterioară"
                disabled={monday.getTime() <= thisMonday.getTime() || busy}
                onClick={() => changeWeek(-1)}
                className="h-9 rounded-lg border border-black/10 px-3 text-sm hover:bg-bg disabled:opacity-40"
              >
                ←
              </button>
              <button
                type="button"
                aria-label="Săptămâna următoare"
                disabled={busy}
                onClick={() => changeWeek(1)}
                className="h-9 rounded-lg border border-black/10 px-3 text-sm hover:bg-bg disabled:opacity-40"
              >
                →
              </button>
            </div>
          </div>

          <div className="mt-3">
            {loadError && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                Calendarul nu a putut fi încărcat: {loadError}
              </p>
            )}
            {!days && !loadError && <p className="py-6 text-center text-sm text-muted">Se încarcă intervalele…</p>}
            {days && days.length > 0 && (
              <TimeGrid
                days={days}
                timezone={TIMEZONE}
                selectedStartTime={choice?.slot.startTime ?? null}
                onSelect={(date, slot) => {
                  setPicked({ bookingId: booking.id, date, slot });
                  setError(null);
                }}
                canSelect={freeSlot}
              />
            )}
            {days && days.length === 0 && !loadError && (
              <p className="py-6 text-center text-sm text-muted">Nu există intervale publicate în această săptămână.</p>
            )}
            <TimeGridLegend />
          </div>

          <div className="mt-4 rounded-xl bg-bg px-4 py-3 text-[13px]">
            {choice ? (
              <p>
                <span className="text-muted">Din</span>{" "}
                <span className="font-semibold text-heading">
                  {formatDate(booking.date)}, {hourLabel(booking.hour)}
                </span>{" "}
                <span className="text-muted">în</span>{" "}
                <span className="font-semibold text-primary">
                  {formatDate(choice.date)}, {clock(choice.slot.startTime)}–{clock(choice.slot.endTime)}
                </span>
              </p>
            ) : (
              <p className="text-muted">Alege din calendar intervalul nou.</p>
            )}
          </div>

          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={close}
              className="h-10 rounded-lg border border-black/10 bg-white px-4 text-[13px] font-semibold text-heading hover:bg-bg disabled:opacity-50"
            >
              Renunță
            </button>
            <button
              type="button"
              disabled={!choice || busy}
              onClick={() => void confirm()}
              className="h-10 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {busy ? "Se mută…" : "Mută rezervarea"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
