import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import {
  getNotifications,
  markAllRead,
  setNotificationRead,
  type NotificationTab,
  type TimeSlot,
  type UserNotification,
} from "../api/notifications";
import NotificationPreferencesDialog from "../components/notifications/NotificationPreferencesDialog";
import { useBookings } from "../context/useBookings";
import { notifyNotificationsChanged } from "../hooks/useUnreadNotifications";

// Pagina „Notificări” din meniul din stânga (KAN-53): notificările utilizatorului, citite și
// necitite, pe taburi, cu butoanele din card:
//   - „Acceptă oferta” / „Solicită mutarea” și „Refuz oferta” / „Păstrez ora” (lista de așteptare);
//   - „Vezi rezervarea” (deschide detaliile în „Programările mele”);
//   - „Nu mai poți ajunge? Eliberează locul” (pagina de anulare rapidă din reminder).
// Butonul „Preferințe” deschide alegerea notificărilor care vin și pe e-mail.
// Orice buton al unei notificări o marchează și citită.

const TIMEZONE = "Europe/Bucharest";

const TABS: Array<{ key: NotificationTab; label: string }> = [
  { key: "all", label: "Toate" },
  { key: "unread", label: "Necitite" },
  { key: "bookings", label: "Rezervări" },
  { key: "waitlist", label: "Lista de așteptare" },
  { key: "campus_incidents", label: "Campus și incidente" },
];

/** Eticheta categoriei, afișată deasupra titlului. */
const CATEGORY_LABEL: Record<string, string> = {
  booking_confirmation: "Rezervare",
  reminder: "Reminder",
  cancellation: "Anulare",
  waitlist_offer: "Lista de așteptare",
  university_activity: "Activitate USV",
  maintenance: "Mentenanță",
  incident_urgent: "Incident",
  reopening: "Redeschidere",
  payment_receipt: "Plată",
  payment_refund: "Rambursare",
  payment_expired: "Plată expirată",
  report_update: "Sesizare",
};

const EMPTY_TEXT: Record<NotificationTab, string> = {
  all: "Nu ai notificări. Aici apar confirmările, reminderele, ofertele din lista de așteptare și anunțurile campusului.",
  unread: "Ai citit tot. Notificările noi apar aici.",
  bookings: "Nu ai notificări despre rezervări sau plăți.",
  waitlist: "Nu ai oferte din lista de așteptare.",
  campus_incidents: "Nu există anunțuri despre campus, mentenanță sau sesizările tale.",
};

const dayKey = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const clock = (iso: string) =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** „azi, 10:20”, „ieri, 18:05” sau „12 decembrie, 09:15”. */
function momentLabel(iso: string) {
  const date = new Date(iso);
  const today = dayKey(new Date());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000));
  const key = dayKey(date);
  const day =
    key === today
      ? "azi"
      : key === yesterday
        ? "ieri"
        : new Intl.DateTimeFormat("ro-RO", { timeZone: TIMEZONE, day: "numeric", month: "long" }).format(date);
  return `${day}, ${clock(iso)}`;
}

/** „joi, 17 decembrie, 15:00–16:00”. */
function slotLabel(slot: TimeSlot) {
  const day = new Intl.DateTimeFormat("ro-RO", { timeZone: TIMEZONE, weekday: "long", day: "numeric", month: "long" }).format(
    new Date(slot.startTime),
  );
  return `${day}, ${clock(slot.startTime)}–${clock(slot.endTime)}`;
}

type Result = { text: string; error?: boolean };

/**
 * Notificările care vorbesc despre o rezervare încă activă (confirmarea, reminderul, chitanța).
 * Dacă rezervarea a fost între timp anulată sau s-a încheiat, cardul spune asta, ca reminderul
 * să nu mai pară valabil după ce ai eliberat locul.
 */
const ABOUT_ACTIVE_BOOKING = new Set(["booking_confirmation", "reminder", "payment_receipt"]);

export default function NotificationsPage() {
  const navigate = useNavigate();
  const { acceptOffer, declineOffer, bookings } = useBookings();
  const [tab, setTab] = useState<NotificationTab>("all");
  // Notificările încărcate pentru tabul curent (paginile se adaugă la „Încarcă mai multe”).
  const [load, setLoad] = useState<{ tab: NotificationTab; items: UserNotification[]; page: number; totalPages: number } | null>(
    null,
  );
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [preferencesOpen, setPreferencesOpen] = useState(false);

  // Prima pagină a tabului: la schimbarea tabului și după fiecare acțiune (`version`).
  useEffect(() => {
    const controller = new AbortController();
    getNotifications(tab, 1, controller.signal)
      .then((page) => {
        setLoad({ tab, items: page.items, page: page.page, totalPages: page.totalPages });
        setUnread(page.unreadCount);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Notificările nu au putut fi încărcate.");
      });
    return () => controller.abort();
  }, [tab, version]);

  const items = load?.tab === tab ? load.items : null;
  const reload = useCallback(() => {
    setVersion((v) => v + 1);
    notifyNotificationsChanged(); // insigna din meniu se recitește
  }, []);

  const loadMore = async () => {
    if (!load || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await getNotifications(tab, load.page + 1);
      setLoad((current) =>
        current && current.tab === tab
          ? {
              ...current,
              // Fără dubluri, dacă între timp au sosit notificări noi.
              items: [...current.items, ...next.items.filter((n) => !current.items.some((c) => c.id === n.id))],
              page: next.page,
              totalPages: next.totalPages,
            }
          : current,
      );
    } catch {
      setResult({ text: "Notificările mai vechi nu au putut fi încărcate.", error: true });
    } finally {
      setLoadingMore(false);
    }
  };

  /** Citită / necitită: în listă imediat, la server în fundal (la eroare se reîncarcă). */
  const toggleRead = (notification: UserNotification, read: boolean) => {
    setLoad((current) =>
      current ? { ...current, items: current.items.map((n) => (n.id === notification.id ? { ...n, read } : n)) } : current,
    );
    setUnread((n) => Math.max(0, n + (read ? -1 : 1)));
    setNotificationRead(notification.id, read)
      .then(() => notifyNotificationsChanged())
      .catch(() => reload());
  };

  const readAll = async () => {
    setResult(null);
    try {
      await markAllRead();
      reload();
    } catch {
      setResult({ text: "Notificările nu au putut fi marcate ca citite.", error: true });
    }
  };

  /** Mesajul pentru erorile ofertei (aceleași coduri ca în „Programările mele”). */
  const offerError = (err: unknown): string => {
    const code = err instanceof ApiError ? err.code : undefined;
    if (code === "SLOT_NO_LONGER_AVAILABLE")
      return "Intervalul a fost ocupat între timp. Rezervarea ta rămâne neschimbată și ești în continuare pe listă.";
    if (code === "OFFER_EXPIRED" || code === "NO_ACTIVE_OFFER")
      return "Oferta nu mai este valabilă (a expirat sau a trecut la următorul de pe listă).";
    return err instanceof Error && err.message ? err.message : "Răspunsul nu a putut fi trimis. Încearcă din nou.";
  };

  const accept = async (notification: UserNotification, entryId: string) => {
    setBusyId(notification.id);
    setResult(null);
    try {
      const booking = await acceptOffer(entryId);
      if (!notification.read) await setNotificationRead(notification.id, true).catch(() => undefined);
      setResult({
        text:
          booking.status === "pending_payment"
            ? `Ai primit intervalul (${booking.code}). Plătește rezervarea din „Programările mele”${
                booking.paymentDueAt ? ` până la ${clock(booking.paymentDueAt)}` : ""
              }, altfel intervalul se eliberează.`
            : notification.offer?.replacesNotAdds
              ? `Rezervarea a fost mutată (${booking.code}). Ora veche s-a eliberat.`
              : `Rezervarea ${booking.code} este confirmată.`,
      });
    } catch (err) {
      setResult({ text: offerError(err), error: true });
    } finally {
      setBusyId(null);
      reload();
    }
  };

  const decline = async (notification: UserNotification, entryId: string) => {
    setBusyId(notification.id);
    setResult(null);
    try {
      await declineOffer(entryId);
      if (!notification.read) await setNotificationRead(notification.id, true).catch(() => undefined);
      setResult({
        text: notification.offer?.replacesNotAdds
          ? "Ți-ai păstrat ora. Oferta a trecut la următorul de pe listă."
          : "Ai refuzat oferta. Locul a trecut la următorul de pe listă.",
      });
    } catch (err) {
      setResult({ text: offerError(err), error: true });
    } finally {
      setBusyId(null);
      reload();
    }
  };

  /** Butoanele care duc în altă pagină: marchează notificarea citită și navighează. */
  const follow = (notification: UserNotification, to: string) => {
    if (!notification.read) {
      setNotificationRead(notification.id, true)
        .then(() => notifyNotificationsChanged())
        .catch(() => undefined);
    }
    navigate(to);
  };

  /** Starea de acum a rezervării din notificare, dacă nu mai este activă (altfel null). */
  const bookingNote = (n: UserNotification): string | null => {
    if (!n.bookingId || !ABOUT_ACTIVE_BOOKING.has(n.category)) return null;
    const booking = bookings.find((b) => b.id === n.bookingId);
    if (booking?.status === "cancelled") {
      const at = booking.source?.cancelledAt ? ` (${momentLabel(booking.source.cancelledAt)})` : "";
      return booking.source?.cancelledBy === "user"
        ? `Ai eliberat locul: rezervarea a fost anulată${at}.`
        : `Rezervarea a fost anulată${at}.`;
    }
    if (booking?.status === "past") return "Rezervarea s-a încheiat.";
    return null;
  };

  const hasMore = load?.tab === tab && load.page < load.totalPages;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-primary">Ce s-a schimbat</p>
          <h1 className="mt-2 text-[38px] leading-tight font-normal tracking-tight text-heading">Notificări</h1>
          <p className="mt-2 text-[15px] text-muted">
            Confirmări, remindere, oferte din lista de așteptare și anunțurile campusului, într-un singur loc.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPreferencesOpen(true)}
            className="inline-flex h-11 items-center rounded-lg border border-black/10 bg-white px-[18px] text-[13px] font-semibold text-heading hover:bg-bg"
          >
            Preferințe
          </button>
          <button
            type="button"
            disabled={unread === 0}
            onClick={() => void readAll()}
            className="inline-flex h-11 items-center rounded-lg border border-black/10 bg-white px-[18px] text-[13px] font-semibold text-heading hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50"
          >
            Marchează toate ca citite
          </button>
        </div>
      </div>
      <NotificationPreferencesDialog open={preferencesOpen} onClose={() => setPreferencesOpen(false)} />

      {result && (
        <p
          role={result.error ? "alert" : "status"}
          className={`mt-6 rounded-xl px-4 py-3 text-sm ${result.error ? "bg-red-50 text-red-700" : "bg-[#e6f1ef] text-primary"}`}
        >
          {result.text}
        </p>
      )}

      <div role="tablist" className="mt-8 flex gap-8 overflow-x-auto overflow-y-hidden border-b border-black/10">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`-mb-px whitespace-nowrap border-b-2 pb-3 text-[15px] ${
              tab === t.key ? "border-primary text-primary" : "border-transparent text-muted hover:text-heading"
            }`}
          >
            {t.label}
            {t.key === "unread" && unread > 0 ? ` · ${unread}` : ""}
          </button>
        ))}
      </div>

      <section className="mt-6 flex max-w-[860px] flex-col gap-3" aria-live="polite">
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
            Notificările nu au putut fi încărcate: {error}
          </p>
        )}
        {!items && !error && <p className="py-6 text-sm text-muted">Se încarcă notificările…</p>}
        {items && items.length === 0 && (
          <p className="rounded-2xl border border-black/10 bg-white p-6 text-sm text-muted">{EMPTY_TEXT[tab]}</p>
        )}
        {items?.map((n) => {
          const busy = busyId === n.id;
          // Intrarea din lista de așteptare, pentru „Refuz”: din acțiune sau din `related`.
          const entryId = n.action?.type === "accept_waitlist_offer" ? n.action.waitlistEntryId : n.waitlistEntryId;
          return (
            <article
              key={n.id}
              className={`flex gap-4 rounded-2xl border bg-white p-5 ${n.read ? "border-black/10" : "border-primary/30 bg-[#fbfdfc]"}`}
            >
              <span
                aria-hidden="true"
                className={`mt-2 size-2.5 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-primary"}`}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-semibold uppercase tracking-wide text-primary">
                    {CATEGORY_LABEL[n.category] ?? "Notificare"}
                  </span>
                  {n.urgent && <span className="rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-700">Urgent</span>}
                  <span className="text-muted">· {momentLabel(n.createdAt)}</span>
                </div>
                <h2 className="text-[15px] font-semibold text-heading">
                  {n.title}
                  {!n.read && <span className="sr-only"> (necitită)</span>}
                </h2>
                {/* Textul vine de la server și e afișat ca text simplu. */}
                {n.body && <p className="whitespace-pre-line text-[13px] leading-relaxed text-muted">{n.body}</p>}

                {bookingNote(n) && (
                  <p className="mt-1 w-fit rounded-lg bg-black/5 px-3 py-1.5 text-[12px] font-semibold text-muted">
                    {bookingNote(n)}
                  </p>
                )}

                {n.offer && (
                  <div className="mt-2 rounded-xl bg-[#f3f8f7] px-4 py-3 text-[13px]">
                    {n.offer.current && (
                      <p className="text-muted">
                        Ora ta acum: <span className="text-heading">{slotLabel(n.offer.current)}</span>
                      </p>
                    )}
                    <p className="text-muted">
                      {n.offer.replacesNotAdds ? "Ora propusă" : "Intervalul eliberat"}:{" "}
                      <span className="font-semibold text-heading">{slotLabel(n.offer.alternative)}</span>
                    </p>
                    <p className="mt-1 text-[12px] text-muted">
                      {n.offer.replacesNotAdds
                        ? "Acceptarea mută rezervarea actuală, nu adaugă una nouă. Cota lunară rămâne aceeași."
                        : "Acceptarea creează rezervarea; dacă are preț, o plătești din „Programările mele”."}
                    </p>
                    {n.offer.offerExpiresAt && (
                      <p className="mt-1 text-[12px] font-semibold text-amber-800">
                        Oferta expiră {momentLabel(n.offer.offerExpiresAt)}.
                      </p>
                    )}
                  </div>
                )}

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {n.action?.type === "accept_waitlist_offer" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void accept(n, n.action?.type === "accept_waitlist_offer" ? n.action.waitlistEntryId : "")}
                      className="h-10 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {busy ? "Se trimite…" : n.action.label}
                    </button>
                  )}
                  {n.offer && entryId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void decline(n, entryId)}
                      className="h-10 rounded-lg border border-black/10 bg-white px-4 text-[13px] font-semibold text-heading hover:bg-bg disabled:opacity-50"
                    >
                      {n.offer.replacesNotAdds ? "Păstrez ora" : "Refuz oferta"}
                    </button>
                  )}
                  {n.action?.type === "open_booking" && (
                    <button
                      type="button"
                      onClick={() =>
                        follow(n, `/programari?rezervare=${encodeURIComponent(n.action?.type === "open_booking" ? n.action.bookingId : "")}`)
                      }
                      className="h-10 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white hover:opacity-90"
                    >
                      {n.action.label}
                    </button>
                  )}
                  {n.category === "report_update" && (
                    <button
                      type="button"
                      onClick={() => follow(n, "/sesizari")}
                      className="h-10 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white hover:opacity-90"
                    >
                      Vezi sesizările
                    </button>
                  )}
                  {n.action?.type === "quick_cancel" && (
                    <button
                      type="button"
                      onClick={() =>
                        follow(n, `/anulare-rapida/${encodeURIComponent(n.action?.type === "quick_cancel" ? n.action.token : "")}`)
                      }
                      className="h-10 rounded-lg border border-red-200 bg-white px-4 text-[13px] font-semibold text-red-700 hover:bg-red-50"
                    >
                      {n.action.label}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleRead(n, !n.read)}
                    className="ml-auto text-[12px] text-muted hover:text-heading hover:underline"
                  >
                    {n.read ? "Marchează necitită" : "Marchează citită"}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
        {hasMore && (
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadMore()}
            className="mx-auto mt-2 h-10 rounded-lg border border-black/10 bg-white px-5 text-[13px] font-semibold text-heading hover:bg-bg disabled:opacity-50"
          >
            {loadingMore ? "Se încarcă…" : "Încarcă notificări mai vechi"}
          </button>
        )}
      </section>
    </>
  );
}
