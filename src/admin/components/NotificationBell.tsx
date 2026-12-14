// Clopoțelul din antetul zonei de administrare: notificările administratorului, doar în aplicație.
//
//   - insigna arată câte notificări necitite are (GET /notifications/unread-count, reîmprospătat
//     la fiecare minut și la revenirea în fereastră);
//   - la deschidere: cele mai noi 10 notificări (GET /notifications), cu titlul, textul și momentul;
//   - butonul unei notificări (ex. „Vezi sesizările”) o marchează citită (PATCH /notifications/{id})
//     și duce la pagina din administrare; „Marchează toate ca citite” (POST /notifications/read-all).
// Administratorii primesc aici sesizările noi și alertele către utilizatori care nu au putut fi livrate.

import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "../../api/client";
import { BellIcon } from "../AdminIcons";
import {
  getAdminNotifications,
  getUnreadNotificationsCount,
  markAllNotificationsRead,
  markNotificationRead,
  type AdminNotification,
} from "../api";
import { bucharestParts, formatClock, formatDayMonth, todayInBucharest } from "../time";

/** Cât de des se reîmprospătează insigna (ms). */
const POLL_MS = 60_000;

/** „azi, 14:32” sau „12 decembrie, 09:15”. */
function momentLabel(iso: string) {
  const { date } = bucharestParts(iso);
  return `${date === todayInBucharest() ? "azi" : formatDayMonth(date)}, ${formatClock(iso)}`;
}

export default function NotificationBell({ onUnauthorized }: { onUnauthorized: () => void }) {
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<AdminNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** 401 → deconectare; altfel mesajul de eroare (insigna nu afișează erori). */
  const handle = useCallback(
    (err: unknown, quiet = false) => {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else if (!quiet) setError(err instanceof Error ? err.message : "Notificările nu au putut fi încărcate.");
    },
    [onUnauthorized],
  );

  // Insigna: la pornire, la fiecare minut și când fereastra redevine vizibilă.
  useEffect(() => {
    let controller = new AbortController();
    const refresh = () => {
      controller.abort();
      controller = new AbortController();
      getUnreadNotificationsCount(controller.signal)
        .then(setUnread)
        .catch((err: unknown) => {
          if (!controller.signal.aborted) handle(err, true);
        });
    };
    refresh();
    const timer = window.setInterval(refresh, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [handle]);

  // Lista: la fiecare deschidere a panoului.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    getAdminNotifications(controller.signal)
      .then((page) => {
        setItems(page.items);
        setUnread(page.unreadCount);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) handle(err);
      });
    return () => controller.abort();
  }, [open, handle]);

  // Panoul se închide la click în afara lui sau la Escape.
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  /** Marchează o notificare citită (în listă imediat; la server în fundal). */
  const markRead = (notification: AdminNotification) => {
    if (notification.read) return;
    setItems((current) => current?.map((n) => (n.id === notification.id ? { ...n, read: true } : n)) ?? current);
    setUnread((n) => Math.max(0, n - 1));
    markNotificationRead(notification.id).catch((err: unknown) => handle(err, true));
  };

  /** Butonul notificării: o marchează citită și deschide pagina din administrare. */
  const follow = (notification: AdminNotification) => {
    markRead(notification);
    setOpen(false);
    if (notification.action) navigate(notification.action.href);
  };

  const readAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await markAllNotificationsRead();
      setItems((current) => current?.map((n) => ({ ...n, read: true })) ?? current);
      setUnread(0);
    } catch (err) {
      handle(err);
    } finally {
      setBusy(false);
    }
  };

  const badge = unread > 9 ? "9+" : String(unread);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={unread > 0 ? `Notificări: ${unread} necitite` : "Notificări"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          // La fiecare deschidere pornim fără eroarea de data trecută.
          if (!open) setError(null);
          setOpen(!open);
        }}
        className="relative grid size-8 place-items-center rounded-md text-heading hover:bg-black/5"
      >
        <BellIcon className="size-[18px]" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#ac443c] px-1 text-[9px] leading-none font-bold text-white">
            {badge}
          </span>
        )}
      </button>

      {open && (
        <section
          role="dialog"
          aria-label="Notificări"
          className="absolute right-0 z-20 mt-2 flex max-h-[70vh] w-[380px] flex-col overflow-hidden rounded-xl border border-[#dde5e2] bg-white shadow-lg"
        >
          <header className="flex items-center justify-between gap-3 border-b border-[#eef3f1] px-4 py-3">
            <p className="text-sm font-semibold text-heading">Notificări</p>
            <button
              type="button"
              disabled={busy || unread === 0}
              onClick={() => void readAll()}
              className="text-xs font-semibold text-primary hover:underline disabled:text-muted disabled:no-underline"
            >
              Marchează toate ca citite
            </button>
          </header>

          <div className="overflow-y-auto">
            {error && <p className="px-4 py-3 text-xs text-[#ac443c]">{error}</p>}
            {!items && !error && <p className="px-4 py-6 text-center text-xs text-muted">Se încarcă…</p>}
            {items && items.length === 0 && (
              <p className="px-4 py-6 text-center text-xs text-muted">Nu ai notificări. Aici apar sesizările noi și alertele nelivrate.</p>
            )}
            {items && items.length > 0 && (
              <ul className="divide-y divide-[#eef3f1]">
                {items.map((n) => (
                  <li key={n.id} className={`flex gap-3 px-4 py-3 ${n.read ? "" : "bg-[#f3f8f7]"}`}>
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-primary"}`}
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <p className="text-[13px] font-semibold text-heading">
                        {n.title}
                        {!n.read && <span className="sr-only"> (necitită)</span>}
                      </p>
                      {/* Textul vine de la server, afișat ca text simplu. */}
                      {n.body && <p className="line-clamp-3 text-xs leading-normal text-muted">{n.body}</p>}
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-[11px] text-muted">{momentLabel(n.createdAt)}</span>
                        {n.action && (
                          <button
                            type="button"
                            onClick={() => follow(n)}
                            className="text-xs font-semibold text-primary hover:underline"
                          >
                            {n.action.label} →
                          </button>
                        )}
                        {!n.read && (
                          <button type="button" onClick={() => markRead(n)} className="text-xs text-muted hover:underline">
                            Marchează citită
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
