import { useState } from "react";
import { Link } from "react-router-dom";
import Button from "../common/Button";
import { ApiError } from "../../api/client";
import type { SlotCell } from "../../api/facilities";
import { useBookings } from "../../context/useBookings";
import { relativeDayLabel } from "../../utils/bookingDisplay";
import { formatDate, hourLabel } from "../../utils/dates";

type Props = {
  facility: { id: string; name: string };
  date: string;
  slot: SlotCell;
  timezone: string;
  /** Intervalul nu mai este ocupat (s-a eliberat între timp): calendarul se recitește. */
  onSlotChanged: () => void;
};

function timeLabel(value: string, timezone: string) {
  return new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(new Date(value));
}

/** Același moment, indiferent de forma textului (ex. „+02:00” față de „Z”). */
const sameInstant = (a: string, b: string) => Date.parse(a) === Date.parse(b);

/** Mesajul pentru erorile 409 ale înscrierii; restul păstrează textul serverului. */
function joinErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "SLOT_IS_FREE_BOOK_DIRECTLY") return "Intervalul s-a eliberat între timp. Îl poți rezerva direct din calendar.";
    if (error.code === "ALREADY_ON_WAITLIST") return "Ești deja pe lista de așteptare pentru acest interval.";
    if (error.code === "WAITLIST_NOT_AVAILABLE_FOR_BLOCKED_SLOT")
      return "Intervalul a fost blocat (activitate USV sau mentenanță), deci nu are listă de așteptare.";
  }
  return error instanceof Error && error.message ? error.message : "Înscrierea nu a reușit. Încearcă din nou.";
}

/**
 * Coloana din dreapta a paginii unei facilități, când intervalul ales este ocupat:
 * înscrierea pe lista de așteptare (POST /waitlist). Utilizatorul alege ce se întâmplă
 * la eliberare: o rezervare nouă sau mutarea uneia dintre rezervările lui viitoare
 * (`replaceBookingId`, mutarea înlocuiește rezervarea și nu consumă cota).
 * Dacă e deja pe listă pentru acest interval, panoul arată poziția și renunțarea.
 */
export default function WaitlistJoinPanel({ facility, date, slot, timezone, onSlotChanged }: Props) {
  const { bookings, waitlist, joinWaitlist, leaveWaitlist } = useBookings();
  const [replaceId, setReplaceId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);

  // Intrarea mea deschisă pe acest interval (dacă există).
  const entry = waitlist.find((item) => item.facility.id === facility.id && sameInstant(item.startTime, slot.startTime));
  // Rezervările care se pot muta: viitoare, confirmate (nu cele care așteaptă plata).
  const movable = bookings.filter(
    (booking) => booking.status === "upcoming" && !booking.awaitingPayment && booking.source?.status === "confirmed",
  );
  const waiting = slot.waitlistCount ?? 0;

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      await joinWaitlist({
        facilityId: facility.id,
        startTime: slot.startTime,
        endTime: slot.endTime,
        replaceBookingId: replaceId || null,
      });
      setJoined(true);
    } catch (joinError) {
      setError(joinErrorMessage(joinError));
      if (joinError instanceof ApiError && joinError.code === "SLOT_IS_FREE_BOOK_DIRECTLY") onSlotChanged();
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    if (!entry) return;
    setBusy(true);
    setError(null);
    try {
      await leaveWaitlist(entry.id);
      setJoined(false);
    } catch {
      setError("Nu am putut renunța. Încearcă din nou.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="mb-2 font-semibold">Interval ocupat</h2>
      <p className="text-sm">{facility.name}</p>
      <p className="mt-1 text-sm text-muted">
        {formatDate(date)}, {timeLabel(slot.startTime, timezone)}–{timeLabel(slot.endTime, timezone)}
      </p>

      {entry ? (
        <>
          <p className="mt-4 w-fit rounded-md bg-[#e3f0ee] px-2.5 py-1 text-[11px] font-semibold text-primary">
            {entry.status === "offered" ? "Ai primit o ofertă" : `Ești pe listă · poziția ${entry.position ?? "–"}`}
          </p>
          <p role="status" className="mt-3 text-sm text-muted">
            {joined
              ? "Te-ai înscris. Te anunțăm când se eliberează locul; oferta o accepți din „Programările mele” sau din notificări."
              : entry.status === "offered"
                ? "Locul s-a eliberat pentru tine. Răspunde la ofertă din „Programările mele”."
                : "Te anunțăm când se eliberează locul."}
          </p>
          <Link to="/programari" className="mt-3 inline-block text-sm font-semibold text-primary hover:underline">
            Vezi în „Programările mele”
          </Link>
          {entry.status === "active" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void leave()}
              className="mt-3 block text-sm font-semibold text-red-700 hover:underline disabled:opacity-50"
            >
              {busy ? "Se renunță…" : "Renunță la lista de așteptare"}
            </button>
          )}
        </>
      ) : (
        <>
          <p className="mt-3 text-sm text-muted">
            {waiting > 0
              ? `${waiting === 1 ? "O persoană așteaptă" : `${waiting} persoane așteaptă`} deja acest interval.`
              : "Nimeni nu așteaptă încă acest interval."}{" "}
            Dacă rezervarea se anulează, primul de pe listă primește o ofertă.
          </p>

          {movable.length > 0 && (
            <fieldset className="mt-4">
              <legend className="text-sm font-medium text-heading">Dacă se eliberează</legend>
              <label className="mt-2 flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="waitlist-replace"
                  value=""
                  checked={replaceId === ""}
                  onChange={() => setReplaceId("")}
                  className="mt-1 accent-primary"
                />
                Vreau o rezervare nouă
              </label>
              {movable.map((booking) => (
                <label key={booking.id} className="mt-2 flex items-start gap-2 text-sm">
                  <input
                    type="radio"
                    name="waitlist-replace"
                    value={booking.id}
                    checked={replaceId === booking.id}
                    onChange={() => setReplaceId(booking.id)}
                    className="mt-1 accent-primary"
                  />
                  <span>
                    Mut aici rezervarea {booking.facilityName}, {relativeDayLabel(booking.date)}, {hourLabel(booking.hour)}
                  </span>
                </label>
              ))}
              {replaceId && (
                <p className="mt-2 text-xs text-muted">
                  Mutarea înlocuiește rezervarea aleasă, fără să adauge una nouă, deci cota lunară rămâne aceeași.
                  Rezervarea actuală se păstrează până accepți oferta.
                </p>
              )}
            </fieldset>
          )}

          <Button className="mt-4 w-full" disabled={busy} onClick={() => void join()}>
            {busy ? "Se trimite…" : "Intră pe lista de așteptare"}
          </Button>
        </>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
