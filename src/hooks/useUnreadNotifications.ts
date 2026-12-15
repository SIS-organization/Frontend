import { useEffect, useState } from "react";
import { getUnreadCount } from "../api/notifications";

/** Evenimentul trimis de pagina „Notificări” când se schimbă ceva (citite, ofertă acceptată). */
export const NOTIFICATIONS_CHANGED_EVENT = "usv-notifications-changed";

/** Anunță meniul că numărul de necitite trebuie recitit. */
export function notifyNotificationsChanged() {
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
}

/** Cât de des se recitește numărul de notificări necitite (ms). */
const POLL_MS = 60_000;

/**
 * Numărul de notificări necitite, pentru insigna din meniu (GET /notifications/unread-count).
 * Se recitește la pornire, la fiecare minut, când fereastra redevine vizibilă și când pagina
 * „Notificări” anunță o schimbare. Erorile nu se afișează: insigna rămâne cum era.
 * `onIncrease` se apelează când numărul crește (a sosit ceva nou, ex. o ofertă din lista de așteptare).
 */
export function useUnreadNotifications(onIncrease?: () => void): number {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let controller = new AbortController();
    let last: number | null = null;
    const refresh = () => {
      controller.abort();
      controller = new AbortController();
      getUnreadCount(controller.signal)
        .then((value) => {
          if (last !== null && value > last) onIncrease?.();
          last = value;
          setUnread(value);
        })
        .catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
    };
  }, [onIncrease]);

  return unread;
}
