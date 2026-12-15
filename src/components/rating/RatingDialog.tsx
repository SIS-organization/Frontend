import { useEffect, useState } from "react";
import Modal from "../common/Modal";
import { StarPicker } from "./Stars";
import { ApiError } from "../../api/client";
import { MAX_COMMENT, deleteRating, getMyRating, saveRating, type Rating } from "../../api/ratings";
import type { Booking } from "../../types";
import { dayMonthYearLabel } from "../../utils/bookingDisplay";
import { hourLabel } from "../../utils/dates";

// Fereastra „Evaluează” pentru o rezervare încheiată: nota 1–5 și un comentariu opțional.
// Dacă rezervarea are deja o evaluare, o încarcă pentru modificare și permite retragerea ei.

type Props = {
  booking: Booking | null;
  onClose: () => void;
  /** Evaluarea a fost salvată (sau `null` = retrasă); pagina își actualizează lista. */
  onChanged: (bookingId: string, rating: Rating | null) => void;
};

/** Mesajul pentru erorile serverului; restul păstrează textul primit. */
function errorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : undefined;
  if (code === "BOOKING_CANCELLED") return "Rezervarea a fost anulată, deci nu poate fi evaluată.";
  if (code === "BOOKING_NOT_FINISHED") return "Poți evalua rezervarea după ce se încheie.";
  return error instanceof Error && error.message ? error.message : "Evaluarea nu a putut fi salvată.";
}

export default function RatingDialog({ booking, onClose, onChanged }: Props) {
  // Evaluarea existentă (null = nu există încă) și ciorna din formular, pe rezervarea curentă.
  const [load, setLoad] = useState<{ bookingId: string; rating: Rating | null; error: string | null } | null>(null);
  const [draft, setDraft] = useState<{ bookingId: string; score: number; comment: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!booking) return;
    const controller = new AbortController();
    getMyRating(booking.id, controller.signal)
      .then((rating) => setLoad({ bookingId: booking.id, rating, error: null }))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoad({ bookingId: booking.id, rating: null, error: err instanceof Error ? err.message : "Evaluarea nu a putut fi încărcată." });
        }
      });
    return () => controller.abort();
  }, [booking]);

  const current = booking && load?.bookingId === booking.id ? load : null;
  const existing = current?.rating ?? null;
  // Ciorna pornește de la evaluarea existentă (sau goală) până la prima modificare.
  const form =
    booking && draft?.bookingId === booking.id
      ? draft
      : { bookingId: booking?.id ?? "", score: existing?.score ?? 0, comment: existing?.comment ?? "" };

  const close = () => {
    if (busy) return;
    setDraft(null);
    setError(null);
    onClose();
  };

  const save = async () => {
    if (!booking || form.score < 1 || busy) return;
    setBusy("save");
    setError(null);
    try {
      const rating = await saveRating(booking.id, form.score, form.comment);
      onChanged(booking.id, rating);
      setDraft(null);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!booking || busy) return;
    setBusy("delete");
    setError(null);
    try {
      await deleteRating(booking.id);
      onChanged(booking.id, null);
      setDraft(null);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open={booking !== null} onClose={close} title={existing ? "Modifică evaluarea" : "Evaluează facilitatea"}>
      {booking && (
        <>
          <p className="text-[13px] text-muted">
            {booking.facilityName} · {dayMonthYearLabel(booking.date)}, {hourLabel(booking.hour)}–{hourLabel(booking.hour + 1)}
          </p>
          {!current && <p className="mt-4 text-sm text-muted">Se încarcă…</p>}
          {current?.error && (
            <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {current.error}
            </p>
          )}
          {current && !current.error && (
            <>
              <p className="mt-5 text-[13px] font-semibold text-heading">Cum a fost?</p>
              <div className="mt-2">
                <StarPicker
                  value={form.score}
                  disabled={busy !== null}
                  onChange={(score) => setDraft({ ...form, bookingId: booking.id, score })}
                />
              </div>
              <label htmlFor="rating-comment" className="mt-5 block text-[13px] font-semibold text-heading">
                Comentariu <span className="font-normal text-muted">(opțional)</span>
              </label>
              <textarea
                id="rating-comment"
                rows={4}
                maxLength={MAX_COMMENT}
                value={form.comment}
                disabled={busy !== null}
                onChange={(event) => setDraft({ ...form, bookingId: booking.id, comment: event.target.value })}
                placeholder="Ce ți-a plăcut sau ce s-ar putea îmbunătăți?"
                className="mt-1.5 w-full rounded-lg border border-black/15 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <p className="mt-1 text-right text-[11px] text-muted">
                {form.comment.length}/{MAX_COMMENT}
              </p>
              <p className="mt-1 text-[12px] text-muted">
                Evaluarea apare pe pagina facilității fără numele tău.
              </p>

              {error && (
                <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                {existing ? (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void remove()}
                    className="text-[13px] font-semibold text-red-700 hover:underline disabled:opacity-50"
                  >
                    {busy === "delete" ? "Se retrage…" : "Retrage evaluarea"}
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={close}
                    className="h-10 rounded-lg border border-black/10 bg-white px-4 text-[13px] font-semibold text-heading hover:bg-bg disabled:opacity-50"
                  >
                    Renunță
                  </button>
                  <button
                    type="button"
                    disabled={form.score < 1 || busy !== null}
                    onClick={() => void save()}
                    className="h-10 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {busy === "save" ? "Se salvează…" : "Salvează"}
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
