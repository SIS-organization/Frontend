// Pagina „Orar și incidente” (Figma: „Administrare · Baza sportivă · Desktop”).
//
// Arată calendarul pe o săptămână al unei facilități: același calendar ca pe
// pagina facilității văzută de utilizatori (`components/booking/TimeGrid`), cu
// aceleași culori și aceeași legendă. În plus, administratorul vede în celule cine
// a rezervat (sau câte locuri sunt ocupate la bazin) și ce activitate / blocare
// ocupă intervalul. Datele vin din apelurile de administrare, conform Swagger:
//   GET /admin/schedule  → starea facilităților + blocările fiecărei zile
//   GET /admin/bookings  → rezervările săptămânii (cu numele utilizatorului)
//   GET /facilities      → lista facilităților, programul și capacitatea lor
//
// Un click pe un interval ocupat sau blocat îl SELECTEAZĂ: dedesubt apar tot ce
// conține (rezervări, curs / eveniment USV, reparație / igienizare) și acțiunile
// lor (Vezi detaliile rezervării, Anulează rezervarea, Editează activitatea,
// Deblocare anticipată, Istoric intervenție).
// „Adaugă activitate USV” și „Blochează interval” deschid formularele, cu ziua și
// facilitatea alese aici deja completate.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import TimeGrid, { TimeGridLegend } from "../../components/booking/TimeGrid";
import { useAuth } from "../../context/useAuth";
import { PlusIcon, ChevronDownIcon } from "../AdminIcons";
import {
  getAdminBookingsForRange,
  getAdminSchedule,
  getFacilityKinds,
  type AdminBooking,
  type AdminSchedule,
  type FacilityKind,
  type FacilityStatus,
  type ScheduleEntry,
  type ScheduleFacility,
} from "../api";
import { BOOKING_STATUS, lei } from "../bookingText";
import ActivityDetailsDialog from "../components/ActivityDetailsDialog";
import BookingDetailsDialog from "../components/BookingDetailsDialog";
import CancelBookingDialog from "../components/CancelBookingDialog";
import { cellText, hasContent, weekDates, weekFromSchedules, weekStart, type WeekCell } from "../scheduleWeek";
import {
  TIMEZONE,
  bucharestParts,
  formatDayMonth,
  formatDayMonthYear,
  formatTimeRange,
  isValidIsoDate,
  shiftDate,
  todayInBucharest,
} from "../time";

// Forma acceptată pentru id-ul din adresă (UUID sau număr); orice altceva e ignorat.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

// Eticheta colorată din cardurile de sus, după starea facilității (culori din Figma).
const STATUS_BADGE: Record<FacilityStatus, { box: string; icon: string; label: string }> = {
  operational: { box: "bg-[#e7f2ef] text-primary", icon: "✓", label: "Operațională" },
  under_maintenance: { box: "bg-[#fcede8] text-[#ac443c]", icon: "⚒", label: "În mentenanță" },
  university_activity: { box: "bg-[#e9edf5] text-[#4a5879]", icon: "▣", label: "Activități USV" },
  closed: { box: "bg-gray-200 text-muted", icon: "■", label: "Închisă" },
};

// Tipul unei blocări, așa cum apare în cardul de selecție.
const BLOCK_LABEL: Record<ScheduleEntry["blockType"], string> = {
  course: "Curs USV",
  event: "Eveniment USV",
  maintenance: "Întreținere",
  repair: "Reparație",
};

// Tot ce s-a încărcat pentru o săptămână. `key` spune pentru ce cerere sunt datele:
// dacă diferă de cererea curentă, pagina știe că încă se încarcă.
type Loaded = {
  key: string;
  /** Orarul fiecărei zile din săptămână (după dată). */
  schedules: Map<string, AdminSchedule>;
  bookings: AdminBooking[];
  facilities: FacilityKind[];
  /** Momentul încărcării: intervalele începute până atunci apar „trecute”. */
  at: number;
  error: { kind: "forbidden" | "missing" | "other"; message: string } | null;
  bookingsError: string | null;
};

const toolButton =
  "rounded-[7px] border border-[#dde5e2] bg-white px-3 py-2 text-xs leading-[1.4] font-semibold text-heading hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50";

/** Transformă o eroare de la server într-un mesaj pentru administrator. */
function describeError(error: unknown): Loaded["error"] {
  if (error instanceof ApiError && error.status === 403) {
    return { kind: "forbidden", message: "Contul tău nu mai are drepturi de administrator." };
  }
  if (error instanceof ApiError && (error.status === 404 || error.status === 501)) {
    return { kind: "missing", message: "Serverul nu oferă încă orarul de administrare (GET /admin/schedule)." };
  }
  return { kind: "other", message: error instanceof Error ? error.message : "Orarul nu a putut fi încărcat." };
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-[#dde5e2] bg-white ${className}`}>{children}</section>;
}

/** Un card din rândul de sus: numele facilității, starea și nota (ex. „Astăzi · 14:00–16:00”). */
function FacilityStatusCard({ facility, capacity }: { facility: ScheduleFacility; capacity: number }) {
  const badge = STATUS_BADGE[facility.status];
  const note = facility.note ?? (capacity > 1 ? `${capacity} rezervări / oră` : null);
  return (
    <Card className="flex min-w-0 flex-col items-start gap-2 px-4 py-3">
      <h2 className="text-[15px] text-heading">{facility.name}</h2>
      <span className={`rounded-md px-2 py-1 text-[11px] font-semibold ${badge.box}`}>
        {badge.icon} {facility.statusLabel ?? badge.label}
      </span>
      {note && <p className="text-[11px] text-muted">{note}</p>}
    </Card>
  );
}

export default function AdminSchedulePage() {
  const { logout } = useAuth();
  const [params, setParams] = useSearchParams();
  const [reloadKey, setReloadKey] = useState(0);
  // Intervalul selectat în calendar (`startTime`), null = nimic selectat.
  const [selectedStart, setSelectedStart] = useState<string | null>(null);
  // Rezervarea afișată în fereastra „Detaliile rezervării” (null = fereastră închisă).
  const [detailsId, setDetailsId] = useState<string | null>(null);
  // Funcție stabilă: fereastra o folosește într-un efect (Escape / focus).
  const closeDetails = useCallback(() => setDetailsId(null), []);
  // Fereastra „Detaliile activității” (id-ul activității deschise sau null).
  const [activityDetailsId, setActivityDetailsId] = useState<string | null>(null);
  const closeActivityDetails = useCallback(() => setActivityDetailsId(null), []);
  // Rezervarea pentru care e deschisă fereastra „Anulează rezervarea” și mesajul de după anulare.
  const [cancelTarget, setCancelTarget] = useState<AdminBooking | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  // Parametrii din adresă sunt date de la utilizator: îi validăm înainte de folosire.
  const rawDay = params.get("zi");
  const day = isValidIsoDate(rawDay) ? rawDay : todayInBucharest();
  const rawFacility = params.get("facilitate");
  const facilityParam = rawFacility && ID_PATTERN.test(rawFacility) ? rawFacility : null;
  // Săptămâna (luni–duminică) care conține ziua aleasă.
  const monday = weekStart(day);
  const dates = weekDates(monday);
  // Săptămâna se încarcă o singură dată pentru toate facilitățile (cardurile de sus
  // le arată pe toate); schimbarea facilității doar alege alt calendar, fără cereri noi.
  const requestKey = `${monday}|${reloadKey}`;
  const loading = loaded?.key !== requestKey;

  // Încărcarea datelor la fiecare schimbare de săptămână / „Reîncearcă”.
  // AbortController anulează cererile vechi: dacă administratorul schimbă repede
  // săptămâna, nu riscăm să afișăm rezervările altei săptămâni.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const days = weekDates(monday);

    (async () => {
      const result: Loaded = {
        key: requestKey,
        schedules: new Map(),
        bookings: [],
        facilities: [],
        at: Date.now(),
        error: null,
        bookingsError: null,
      };
      const [schedules, bookings, kinds] = await Promise.all([
        Promise.allSettled(days.map((date) => getAdminSchedule(date, null, signal))),
        Promise.allSettled([getAdminBookingsForRange(days[0], days[6], null, signal)]).then(([r]) => r),
        Promise.allSettled([getFacilityKinds(signal)]).then(([r]) => r),
      ]);
      if (signal.aborted) return;

      const scheduleFailure = schedules.find((r) => r.status === "rejected");
      const failures = [scheduleFailure, bookings, kinds].flatMap((r) => (r?.status === "rejected" ? [r.reason] : []));
      // 401 = token expirat sau invalid: închidem sesiunea, RequireAuth trimite la /login.
      if (failures.some((e) => e instanceof ApiError && e.status === 401)) {
        logout(); // sesiune expirată → /login
        return;
      }

      if (scheduleFailure?.status === "rejected") result.error = describeError(scheduleFailure.reason);
      schedules.forEach((r, i) => {
        if (r.status === "fulfilled") result.schedules.set(days[i], r.value);
      });

      if (bookings.status === "fulfilled") result.bookings = bookings.value;
      else if (bookings.reason instanceof ApiError && bookings.reason.status === 403) {
        result.error = describeError(bookings.reason);
      } else result.bookingsError = "Rezervările săptămânii nu au putut fi încărcate.";

      // Fără lista facilităților (programul, capacitatea) calendarul nu poate fi desenat.
      if (kinds.status === "fulfilled") result.facilities = kinds.value;
      else result.error ??= describeError(kinds.reason);

      // La 403 nu păstrăm nicio dată primită.
      if (result.error?.kind === "forbidden") {
        result.schedules = new Map();
        result.bookings = [];
        result.facilities = [];
      }
      setLoaded(result);
    })();

    return () => controller.abort();
  }, [monday, requestKey, logout]);

  const facilities = loaded?.facilities ?? [];
  const daySchedule = loaded?.schedules.get(day) ?? null;
  // Facilitatea din adresă, dacă există; altfel prima din listă.
  const facility = facilities.find((f) => f.id === facilityParam) ?? facilities[0] ?? null;
  // Calendarul săptămânii pentru facilitatea aleasă (aceleași celule ca la utilizatori).
  const week =
    loaded && facility
      ? weekFromSchedules({
          dates: weekDates(monday),
          facility,
          schedules: [...loaded.schedules.values()],
          bookings: loaded.bookings,
          now: loaded.at,
        })
      : null;

  const selectedCell = (selectedStart && week?.cells.get(selectedStart)) || null;

  // Ziua și facilitatea stau în adresă (?zi=2026-10-20&facilitate=...), ca pagina să
  // poată fi reîncărcată sau trimisă unui coleg. Schimbarea săptămânii reîncarcă datele.
  const update = (next: { zi?: string; facilitate?: string | null }) => {
    const search = new URLSearchParams(params);
    if (next.zi !== undefined) search.set("zi", next.zi);
    if (next.facilitate !== undefined) {
      if (next.facilitate) search.set("facilitate", next.facilitate);
      else search.delete("facilitate");
    }
    setSelectedStart(null);
    setNotice(null);
    setParams(search);
  };

  // Facilitatea din adresă trebuie să fie una dintre cele primite de la server;
  // altfel (adresă modificată de mână / facilitate ștearsă) o scoatem din adresă.
  const unknownFacility = !loading && facilities.length > 0 && facilityParam && !facilities.some((f) => f.id === facilityParam);
  useEffect(() => {
    if (unknownFacility) {
      const search = new URLSearchParams(params);
      search.delete("facilitate");
      setParams(search, { replace: true });
    }
  }, [unknownFacility, params, setParams]);

  // 403 = contul a pierdut rolul de administrator între timp: nu mai afișăm nimic din orar.
  if (loaded?.error?.kind === "forbidden") {
    return (
      <Card className="p-6">
        <p role="alert" className="text-sm text-[#ac443c]">{loaded.error.message}</p>
      </Card>
    );
  }

  const formQuery = new URLSearchParams(facility ? { zi: day, facilitate: facility.id } : { zi: day }).toString();
  const capacityOf = (facilityId: string) => facilities.find((f) => f.id === facilityId)?.capacity ?? 1;

  return (
    <>
      <div className="flex flex-col items-start gap-4 md:flex-row md:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="text-[11px] font-bold text-primary">ADMINISTRATORUL BAZEI SPORTIVE</p>
          <h1 className="text-[28px] leading-[1.16] text-heading">Orarul rezervărilor</h1>
          <p className="max-w-[710px] text-[13px] leading-normal text-muted">
            Vezi fiecare rezervare pe interval orar, alături de cursuri și mentenanță.
          </p>
        </div>
        {/* Importul orarului unui semestru dintr-un fișier CSV (KAN-106). */}
        <Link
          to="/admin/orar/import"
          className="flex h-10 items-center gap-2 rounded-lg border border-[#dde5e2] bg-white px-[18px] text-[13px] font-semibold text-heading hover:bg-bg"
        >
          Importă orar CSV
        </Link>
        <Link
          to={`/admin/orar/activitate-noua?${formQuery}`}
          className="flex h-10 items-center gap-2 rounded-lg border border-[#dde5e2] bg-white px-[18px] text-[13px] font-semibold text-heading hover:bg-bg"
        >
          Adaugă activitate USV
          <PlusIcon className="size-4" />
        </Link>
      </div>

      {daySchedule && daySchedule.facilities.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {daySchedule.facilities.map((f) => (
            <FacilityStatusCard key={f.facilityId} facility={f} capacity={capacityOf(f.facilityId)} />
          ))}
        </div>
      )}

      {/* Calendarul săptămânii: bara de navigare, calendarul și legenda. */}
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-start gap-3">
          <button type="button" className={toolButton} onClick={() => update({ zi: todayInBucharest() })}>
            Astăzi
          </button>
          <button type="button" className={toolButton} aria-label="Săptămâna anterioară" onClick={() => update({ zi: shiftDate(day, -7) })}>
            ←
          </button>
          <label className="relative cursor-pointer rounded-[7px] bg-primary px-3 py-2 text-xs leading-[1.4] font-semibold text-white">
            {formatDayMonth(dates[0])} – {formatDayMonthYear(dates[6])} ⌄
            <input
              type="date"
              aria-label="Alege săptămâna"
              value={day}
              onClick={(event) => {
                try {
                  event.currentTarget.showPicker();
                } catch {
                  // browsere fără showPicker: câmpul rămâne utilizabil de la tastatură
                }
              }}
              onChange={(event) => {
                if (isValidIsoDate(event.target.value)) update({ zi: event.target.value });
              }}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
          <button type="button" className={toolButton} aria-label="Săptămâna următoare" onClick={() => update({ zi: shiftDate(day, 7) })}>
            →
          </button>
          <div className="relative">
            <select
              aria-label="Facilitatea afișată"
              value={facility?.id ?? ""}
              disabled={facilities.length === 0}
              onChange={(event) => update({ facilitate: event.target.value || null })}
              className={`${toolButton} appearance-none pr-8`}
            >
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-heading" />
          </div>
          {/* Deschide „Blocare pentru mentenanță” cu ziua și facilitatea alese aici. */}
          <Link to={`/admin/orar/blocare?${formQuery}`} className={`${toolButton} flex items-center`}>
            Blochează interval
          </Link>
        </div>

        <div className="flex flex-wrap items-start gap-4 leading-[1.4]">
          <h2 className="min-w-0 flex-1 text-lg text-heading">
            {facility ? `${facility.name} · ${String(facility.openingHour).padStart(2, "0")}:00–${String(facility.closingHour).padStart(2, "0")}:00` : "Orar"}
          </h2>
          <p className="text-xs text-muted md:w-[245px]">Ora locală · {TIMEZONE}</p>
        </div>

        {loaded?.error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
            {loaded.error.message}
            <button type="button" className={toolButton} onClick={() => setReloadKey((k) => k + 1)}>
              Reîncearcă
            </button>
          </div>
        )}
        {loaded?.bookingsError && !loaded.error && (
          <p role="status" className="text-xs text-[#926018]">{loaded.bookingsError}</p>
        )}

        <div className={loading ? "opacity-50" : ""} aria-busy={loading}>
          {loading && !week && <p className="py-10 text-center text-sm text-muted">Se încarcă orarul…</p>}
          {week && facility && (
            <TimeGrid
              days={week.days}
              timezone={TIMEZONE}
              selectedStartTime={selectedCell ? selectedStart : null}
              onSelect={(_, slot) => setSelectedStart(slot.startTime === selectedStart ? null : slot.startTime)}
              // Administratorul poate apăsa orice interval cu rezervări sau blocări.
              canSelect={(slot) => hasContent(week.cells.get(slot.startTime))}
              cellLabel={(slot) => cellText(week.cells.get(slot.startTime), facility.capacity)}
              // Orele consecutive ale aceleiași activități / blocări apar ca o singură celulă.
              rowSpan={(slot) => week.cells.get(slot.startTime)?.span ?? 1}
            />
          )}
          {!loading && !loaded?.error && facilities.length === 0 && (
            <p className="py-10 text-center text-sm text-muted">Nicio facilitate de afișat.</p>
          )}
        </div>

        <TimeGridLegend />
      </Card>

      {/* Fereastra „Detaliile rezervării” (GET /admin/bookings/{id}); 401 → delogare. */}
      <BookingDetailsDialog bookingId={detailsId} onClose={closeDetails} onUnauthorized={logout} />
      <ActivityDetailsDialog
        activityId={activityDetailsId}
        facilityName={facility?.name ?? ""}
        onClose={closeActivityDetails}
        onUnauthorized={logout}
      />

      {/* Fereastra „Anulează rezervarea” (POST /admin/bookings/{id}/cancel). După anulare
          reîncărcăm orarul, ca rezervarea să dispară și intervalul să apară liber. */}
      {cancelTarget && (
        <CancelBookingDialog
          booking={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onUnauthorized={logout}
          onCancelled={(booking, result) => {
            setCancelTarget(null);
            setSelectedStart(null);
            setNotice(
              `Rezervarea ${booking.code} (${booking.userName ?? "fără nume"}) a fost anulată, iar persoana a fost notificată cu motivul.` +
                (result.quotaRestored ? " Cota lunară i-a fost restituită." : "") +
                (result.refund ? ` Plata de ${lei(result.refund.amount)} a fost rambursată integral.` : "") +
                (result.waitlistNotified > 0 ? ` ${result.waitlistNotified} ${result.waitlistNotified === 1 ? "persoană de pe lista de așteptare a fost anunțată" : "persoane de pe lista de așteptare au fost anunțate"}.` : ""),
            );
            setReloadKey((k) => k + 1);
          }}
        />
      )}

      {notice && (
        <p role="status" className="rounded-lg bg-[#e7f2ef] px-4 py-3 text-sm text-primary">
          {notice}
        </p>
      )}

      {/* Sub calendar: ce conține intervalul selectat și acțiunile. */}
      <SelectionCard
        cell={selectedCell}
        facilityName={facility?.name ?? ""}
        incidentCodes={incidentCodes(loaded?.schedules)}
        formQuery={formQuery}
        now={loaded?.at ?? 0}
        onShowBooking={setDetailsId}
        onShowActivity={setActivityDetailsId}
        onCancelBooking={(booking) => {
          setNotice(null);
          setCancelTarget(booking);
        }}
      />
    </>
  );
}

/** Codurile incidentelor active din săptămână (ex. „INC-204”), după id. */
function incidentCodes(schedules: Map<string, AdminSchedule> | undefined): Map<string, string> {
  const codes = new Map<string, string>();
  for (const schedule of schedules?.values() ?? []) {
    if (schedule.activeIncident) codes.set(schedule.activeIncident.id, schedule.activeIncident.code);
  }
  return codes;
}

/** Statusurile în care o rezervare mai poate fi anulată de administrator. */
const CANCELLABLE: readonly AdminBooking["status"][] = ["confirmed", "pending_payment", "in_verification", "awaiting_transfer"];

const primary = "rounded-[7px] bg-primary px-3 py-2 text-xs font-semibold text-white hover:opacity-90";

/**
 * Cardul de sub calendar: tot ce conține intervalul selectat și acțiunile.
 *   - activitate USV  → „Vezi detaliile activității”, „Editează activitatea” (dacă nu s-a încheiat)
 *   - blocare         → „Deblocare anticipată”, „Istoric intervenție”
 *   - rezervare       → „Vezi detaliile rezervării”, „Anulează rezervarea” (dacă e activă)
 * La bazin, un interval poate avea mai multe rezervări: apar toate, una sub alta.
 * Id-urile vin de la server, sunt verificate în api.ts și codificate în adrese.
 */
function SelectionCard(props: {
  cell: WeekCell | null;
  facilityName: string;
  incidentCodes: Map<string, string>;
  /** Ziua și facilitatea, pentru adresele formularelor („?zi=…&facilitate=…”). */
  formQuery: string;
  now: number;
  /** Deschide fereastra „Detaliile rezervării” pentru rezervarea dată. */
  onShowBooking: (bookingId: string) => void;
  /** Deschide fereastra „Detaliile activității” pentru activitatea dată. */
  onShowActivity: (activityId: string) => void;
  /** Deschide fereastra „Anulează rezervarea” pentru rezervarea dată. */
  onCancelBooking: (booking: AdminBooking) => void;
}) {
  const { cell, facilityName, incidentCodes, formQuery, now, onShowBooking, onShowActivity, onCancelBooking } = props;

  if (!cell) {
    return (
      <Card className="flex min-w-0 flex-col gap-2.5 p-4 leading-[1.4]">
        <p className="text-[10px] font-bold text-primary">INTERVAL SELECTAT</p>
        <p className="text-sm text-muted">
          Alege din calendar un interval cu o rezervare, o activitate USV sau o blocare ca să vezi detaliile și acțiunile.
        </p>
      </Card>
    );
  }

  const { slot, entries, bookings } = cell;
  const date = bucharestParts(slot.startTime).date;
  return (
    <Card className="flex min-w-0 flex-col gap-3 p-4 leading-[1.4]">
      <p className="text-[10px] font-bold text-primary">INTERVAL SELECTAT</p>
      <p className="text-lg text-heading">
        {facilityName} · {formatDayMonth(date)} · {formatTimeRange(slot.startTime, cell.endTime)}
      </p>

      {entries.map((entry) => {
        const ended = Date.parse(entry.endTime) <= now;
        const code = entry.incidentId ? incidentCodes.get(entry.incidentId) : null;
        const activityId = entry.activityId;
        return (
          <div key={`${entry.activityId ?? entry.incidentId ?? ""}-${entry.startTime}`} className="flex flex-col gap-2 border-t border-[#dde5e2] pt-3">
            <p className="text-[10px] font-bold text-muted">{entry.activityId ? "ACTIVITATE USV" : "BLOCARE"}</p>
            <p className="text-sm text-heading">{entry.title}</p>
            <p className="text-sm text-muted">
              {formatTimeRange(entry.startTime, entry.endTime)} · {code ?? entry.source ?? BLOCK_LABEL[entry.blockType]}
              {ended && " · încheiată"}
            </p>
            <div className="flex flex-wrap gap-3">
              {/* Activitate USV: detaliile (fereastră, ca la rezervări) mereu; editarea doar dacă nu s-a încheiat. */}
              {activityId && (
                <>
                  <button type="button" onClick={() => onShowActivity(activityId)} className={primary}>
                    Vezi detaliile activității
                  </button>
                  {!ended && (
                    <Link
                      to={`/admin/orar/activitati/${encodeURIComponent(activityId)}?${formQuery}&mod=editare`}
                      className={toolButton}
                    >
                      Editează activitatea
                    </Link>
                  )}
                </>
              )}
              {entry.incidentId && (
                <>
                  {!ended && (
                    <Link to={`/admin/orar/incidente/${encodeURIComponent(entry.incidentId)}?${formQuery}`} className={primary}>
                      Deblocare anticipată
                    </Link>
                  )}
                  <Link
                    to={`/admin/orar/incidente/${encodeURIComponent(entry.incidentId)}?${formQuery}&fila=istoric`}
                    className={ended ? primary : toolButton}
                  >
                    Istoric intervenție
                  </Link>
                </>
              )}
            </div>
          </div>
        );
      })}

      {bookings.map((booking) => (
        <div key={booking.id} className="flex flex-col gap-2 border-t border-[#dde5e2] pt-3">
          <p className="text-[10px] font-bold text-muted">REZERVARE</p>
          <p className="text-sm text-heading">
            {booking.userName ?? "Rezervare"} · {booking.code}
          </p>
          <p className="text-sm text-muted">
            {formatTimeRange(booking.startTime, booking.endTime)} · {BOOKING_STATUS[booking.status]}
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => onShowBooking(booking.id)} className={primary}>
              Vezi detaliile rezervării
            </button>
            {/* Anulare administrativă: doar pentru rezervările active care nu s-au încheiat. */}
            {CANCELLABLE.includes(booking.status) && Date.parse(booking.endTime) > now && (
              <button
                type="button"
                onClick={() => onCancelBooking(booking)}
                className="rounded-[7px] border border-[#f0c9c3] bg-white px-3 py-2 text-xs font-semibold text-[#ac443c] hover:bg-[#fcedea]"
              >
                Anulează rezervarea
              </button>
            )}
          </div>
        </div>
      ))}
    </Card>
  );
}
