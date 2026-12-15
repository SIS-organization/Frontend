import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  confirmQuickCancel,
  getQuickCancel,
  type BookingResponse,
  type CancelBookingResult,
  type QuickCancelInfo,
} from "../api/bookings";
import { ApiError } from "../api/client";
import { formatLei } from "../api/payments";
import { CheckCircleIcon } from "../components/common/AppIcons";
import { useBookings } from "../context/useBookings";

// Pagina de anulare rapidă (/anulare-rapida/{token}), deschisă din reminder:
// „Nu mai poți ajunge? Eliberează locul”. Pașii:
//   1. GET /bookings/quick-cancel/{token} – rezervarea și dacă se mai poate anula;
//   2. confirmarea utilizatorului;
//   3. POST /bookings/quick-cancel/{token} – anularea (cota și rambursarea ca la anularea obișnuită).
// Tokenul e legat de cont: pagina cere autentificarea, iar linkul altcuiva dă „link invalid”.

const TIMEZONE = "Europe/Bucharest";

/** Tokenul este un JWT: litere, cifre, „-”, „_” și „.”; altceva nici nu se trimite la server. */
const VALID_TOKEN = /^[A-Za-z0-9._-]{10,1024}$/;

/** „Miercuri, 16 decembrie 2026” (doar prima literă mare). */
const dayLabel = (iso: string) => {
  const text = new Intl.DateTimeFormat("ro-RO", {
    timeZone: TIMEZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(iso));
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const clock = (iso: string) =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** De ce nu se mai poate anula (codurile din `reasonIfNot` sau din eroarea serverului). */
function blockedText(code: string | null | undefined): string {
  if (code === "CANCELLATION_WINDOW_EXPIRED")
    return "Rezervarea începe în mai puțin de 2 ore, deci nu mai poate fi anulată. Dacă nu ajungi, poți elibera anticipat intervalul după ce începe, din „Programările mele”.";
  if (code === "BOOKING_NOT_CANCELLABLE_IN_STATE")
    return "Rezervarea nu mai este activă: a fost deja anulată sau s-a încheiat.";
  return "Rezervarea nu mai poate fi anulată.";
}

/** Mesajul pentru erorile de încărcare a linkului. */
function linkErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 410 || error.code === "LINK_EXPIRED") return "Linkul a expirat: rezervarea a început deja.";
    if (error.status === 404) return "Linkul nu este valid sau nu aparține contului cu care ești conectat.";
  }
  return error instanceof Error && error.message ? error.message : "Linkul nu a putut fi verificat. Încearcă din nou.";
}

/** Rezumatul rezervării (facilitatea, ziua, ora, codul). */
function BookingSummary({ booking }: { booking: BookingResponse }) {
  return (
    <dl className="mt-5 grid gap-3 rounded-xl bg-bg p-4 text-[13px] sm:grid-cols-2">
      <div>
        <dt className="text-muted">Facilitate</dt>
        <dd className="mt-0.5 font-semibold text-heading">{booking.facility.name}</dd>
      </div>
      <div>
        <dt className="text-muted">Cod rezervare</dt>
        <dd className="mt-0.5 font-semibold text-heading">{booking.code}</dd>
      </div>
      <div>
        <dt className="text-muted">Ziua</dt>
        <dd className="mt-0.5 font-semibold text-heading">{dayLabel(booking.startTime)}</dd>
      </div>
      <div>
        <dt className="text-muted">Interval</dt>
        <dd className="mt-0.5 font-semibold text-heading">
          {clock(booking.startTime)}–{clock(booking.endTime)}
        </dd>
      </div>
    </dl>
  );
}

export default function QuickCancelPage() {
  const { token = "" } = useParams();
  const { addBooking } = useBookings();
  const validToken = VALID_TOKEN.test(token);
  const [load, setLoad] = useState<{ token: string; info: QuickCancelInfo | null; error: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [done, setDone] = useState<CancelBookingResult | null>(null);

  // Pasul 1: verificarea linkului (doar pentru un token cu forma corectă).
  useEffect(() => {
    if (!validToken) return;
    let active = true;
    getQuickCancel(token)
      .then((info) => {
        if (active) setLoad({ token, info, error: null });
      })
      .catch((error: unknown) => {
        if (active) setLoad({ token, info: null, error: linkErrorText(error) });
      });
    return () => {
      active = false;
    };
  }, [token, validToken]);

  const current = load?.token === token ? load : null;
  const info = current?.info ?? null;
  const loadError = !validToken ? "Linkul nu este valid." : (current?.error ?? null);

  // Pasul 3: anularea. Rezervarea anulată și cota se actualizează și în „Programările mele”.
  const confirm = async () => {
    setBusy(true);
    setConfirmError(null);
    try {
      const result = await confirmQuickCancel(token);
      addBooking(result.booking);
      setDone(result);
    } catch (error) {
      setConfirmError(
        error instanceof ApiError && error.code
          ? error.status === 410 || error.status === 404
            ? linkErrorText(error)
            : blockedText(error.code)
          : linkErrorText(error),
      );
    } finally {
      setBusy(false);
    }
  };

  const payment = info?.booking.payment;
  const paid = payment?.status === "succeeded";

  return (
    <div className="mx-auto w-full max-w-[640px]">
      <p className="text-[11px] font-bold uppercase tracking-wide text-primary">Nu mai poți ajunge?</p>
      <h1 className="mt-2 text-[34px] leading-tight font-normal tracking-tight text-heading">Eliberează locul</h1>
      <p className="mt-2 text-[15px] text-muted">
        Anulează rezervarea ca să poată folosi altcineva intervalul. Primul de pe lista de așteptare este anunțat imediat.
      </p>

      <section className="mt-7 rounded-2xl border border-black/10 bg-white p-6">
        {loadError && (
          <>
            <p role="alert" className="text-[15px] text-red-700">
              {loadError}
            </p>
            <Link to="/programari" className="mt-4 inline-block text-sm font-semibold text-primary hover:underline">
              Mergi la „Programările mele”
            </Link>
          </>
        )}

        {!loadError && !info && <p className="text-sm text-muted">Se verifică linkul…</p>}

        {info && done && (
          <div role="status">
            <p className="flex items-center gap-2.5 text-[17px] text-heading">
              <CheckCircleIcon className="size-6 text-primary" />
              Rezervarea a fost anulată
            </p>
            <BookingSummary booking={done.booking} />
            <ul className="mt-4 flex flex-col gap-1.5 text-[13px] text-muted">
              {done.quotaRestored && <li>Ora a revenit în cota ta lunară.</li>}
              {done.refund && <li>Plata de {formatLei(done.refund.amount)} se rambursează integral pe card.</li>}
              {done.waitlistNotified > 0 && (
                <li>
                  {done.waitlistNotified === 1
                    ? "Prima persoană de pe lista de așteptare a fost anunțată."
                    : `${done.waitlistNotified} persoane de pe lista de așteptare au fost anunțate.`}
                </li>
              )}
              <li>Mulțumim că ai lăsat locul altcuiva!</li>
            </ul>
            <Link
              to="/programari"
              className="mt-5 inline-flex h-10 items-center rounded-lg bg-primary px-4 text-[13px] font-semibold text-white hover:opacity-90"
            >
              Înapoi la „Programările mele”
            </Link>
          </div>
        )}

        {info && !done && (
          <>
            <h2 className="text-[17px] text-heading">
              {info.canCancel ? "Confirmi anularea acestei rezervări?" : "Rezervarea nu mai poate fi anulată"}
            </h2>
            <BookingSummary booking={info.booking} />

            {info.canCancel ? (
              <>
                <ul className="mt-4 flex flex-col gap-1.5 text-[13px] text-muted">
                  {info.booking.usesIncludedQuota && <li>Ora revine în cota ta lunară.</li>}
                  {paid && payment && <li>Plata de {formatLei(payment.amount)} se rambursează integral pe card.</li>}
                  <li>Anularea nu poate fi refăcută: intervalul poate fi rezervat imediat de altcineva.</li>
                </ul>
                {confirmError && (
                  <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                    {confirmError}
                  </p>
                )}
                <div className="mt-6 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void confirm()}
                    className="h-11 rounded-lg bg-red-700 px-5 text-[13px] font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                  >
                    {busy ? "Se anulează…" : "Da, eliberează locul"}
                  </button>
                  <Link
                    to="/programari"
                    className="inline-flex h-11 items-center rounded-lg border border-black/10 bg-white px-5 text-[13px] font-semibold text-heading hover:bg-bg"
                  >
                    Păstrez rezervarea
                  </Link>
                </div>
              </>
            ) : (
              <>
                <p className="mt-4 text-[14px] text-muted">{blockedText(info.reasonIfNot)}</p>
                <Link to="/programari" className="mt-4 inline-block text-sm font-semibold text-primary hover:underline">
                  Mergi la „Programările mele”
                </Link>
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
