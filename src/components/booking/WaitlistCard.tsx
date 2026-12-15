import { useState } from "react";
import type { WaitlistEntry } from "../../api/waitlist";
import type { Booking } from "../../types";
import { ListOrderedIcon } from "../common/AppIcons";
import { clockLabel, relativeDayLabel, slotFromIso } from "../../utils/bookingDisplay";
import { hourLabel } from "../../utils/dates";

type Props = {
  entry: WaitlistEntry;
  bookings: Booking[];
  onLeave: (id: string) => Promise<void>;
  /** Acceptă oferta. Mesajul de rezultat (sau de eroare) îl afișează pagina. */
  onAccept: (entry: WaitlistEntry) => Promise<void>;
  /** Refuză oferta („Păstrez ora”). Mesajul îl afișează pagina. */
  onDecline: (entry: WaitlistEntry) => Promise<void>;
};

/** „astăzi, 14:30” — momentul până la care se poate accepta oferta. */
function deadlineLabel(iso: string) {
  return `${relativeDayLabel(slotFromIso(iso).date)}, ${clockLabel(new Date(iso))}`;
}

// Cardul „Lista de așteptare” din „Programările mele”: o intrare activă (poziția și
// renunțarea) sau o ofertă primită (acceptarea sau refuzul ei).
export default function WaitlistCard({ entry, bookings, onLeave, onAccept, onDecline }: Props) {
  // Ce acțiune e în curs („leave” / „accept” / „decline”); butoanele se blochează între timp.
  const [busy, setBusy] = useState<"leave" | "accept" | "decline" | null>(null);
  const [error, setError] = useState(false);
  const slot = slotFromIso(entry.startTime);
  const replaced = bookings.find((booking) => booking.id === entry.replaceBookingId);
  const offered = entry.status === "offered";
  const interval = `${relativeDayLabel(slot.date)}, ${hourLabel(slot.hour)}–${hourLabel(slot.hour + 1)}`;

  const leave = async () => {
    setBusy("leave");
    setError(false);
    try {
      await onLeave(entry.id);
    } catch {
      setError(true);
      setBusy(null);
    }
  };

  /** Acceptarea și refuzul: pagina afișează rezultatul; aici doar deblocăm butoanele. */
  const answer = async (kind: "accept" | "decline") => {
    setBusy(kind);
    setError(false);
    try {
      await (kind === "accept" ? onAccept(entry) : onDecline(entry));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-label="Lista de așteptare"
      className={`rounded-2xl border bg-white p-6 ${offered ? "border-primary/40 ring-1 ring-primary/20" : "border-black/10"}`}
    >
      <h2 className="flex items-center gap-2.5 text-base text-heading">
        <ListOrderedIcon className="size-5 text-primary" />
        Lista de așteptare
      </h2>
      <p
        className={`mt-4 w-fit rounded-md px-2.5 py-1 text-[11px] font-semibold ${
          offered ? "bg-lime text-heading" : "bg-[#e3f0ee] text-primary"
        }`}
      >
        {offered ? "Ofertă primită" : `Activă · poziția ${entry.position ?? "–"}`}
      </p>
      <p className="mt-3 text-[13px] font-semibold text-heading">
        {entry.facility.name} · {interval}
      </p>

      {offered ? (
        <>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            {replaced
              ? `Locul s-a eliberat. Dacă accepți, rezervarea de la ${hourLabel(replaced.hour)} (${relativeDayLabel(replaced.date)}) se mută aici, iar ora veche se eliberează. Cota lunară rămâne aceeași.`
              : "Locul s-a eliberat pentru tine. Dacă accepți, intervalul devine rezervarea ta."}
          </p>
          {entry.offerExpiresAt && (
            <p className="mt-2 text-[12px] font-semibold text-amber-800">
              Oferta expiră {deadlineLabel(entry.offerExpiresAt)}. Apoi trece la următorul de pe listă.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void answer("accept")}
              className="h-10 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {busy === "accept" ? "Se confirmă…" : replaced ? "Solicită mutarea" : "Acceptă oferta"}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void answer("decline")}
              className="h-10 rounded-lg border border-black/10 bg-white px-4 text-[13px] font-semibold text-heading hover:bg-bg disabled:opacity-50"
            >
              {busy === "decline" ? "Se trimite…" : replaced ? "Păstrez ora" : "Refuz oferta"}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            {replaced
              ? `Te anunțăm dacă se eliberează. O mutare va înlocui rezervarea de la ${hourLabel(replaced.hour)}, fără să adauge una nouă.`
              : "Te anunțăm dacă se eliberează un loc în acest interval."}
          </p>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void leave()}
            className="mt-4 text-[13px] font-semibold text-primary hover:underline disabled:opacity-50"
          >
            {busy === "leave" ? "Se renunță…" : "Renunță la lista de așteptare"}
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          Nu am putut renunța. Încearcă din nou.
        </p>
      )}
    </section>
  );
}
