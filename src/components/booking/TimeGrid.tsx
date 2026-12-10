// Calendarul pe o săptămână al unei facilități (7 zile × intervale de 60 de minute).
// Este același calendar în toată aplicația: pagina unei facilități (utilizatori) și
// „Orar și incidente” (administrator). Fără opțiunile `canSelect` / `cellLabel` se
// comportă ca la utilizatori: doar intervalele libere se pot alege.

import { Fragment } from "react";
import type { DayAvailability, SlotCell, SlotStatus } from "../../api/facilities";

type Props = {
  days: DayAvailability[];
  timezone: string;
  selectedStartTime: string | null;
  onSelect: (date: string, slot: SlotCell) => void;
  /**
   * Ce interval se poate apăsa. Implicit: doar cele libere și rezervabile
   * (utilizatori). Administratorul poate apăsa și intervalele ocupate sau blocate,
   * ca să vadă detaliile și acțiunile lor.
   */
  canSelect?: (slot: SlotCell) => boolean;
  /**
   * Textul din celulă. Implicit: starea („Liber”, „Ocupat”, „Curs”…). Administratorul
   * afișează aici numele persoanei, al activității sau câte locuri sunt ocupate.
   * Textul este afișat ca text simplu de React (nu poate rula cod).
   */
  cellLabel?: (slot: SlotCell) => string | null;
};

type CellKey = SlotStatus | "selected" | "unavailable";

const styles: Record<CellKey, string> = {
  free: "border-gray-200 bg-white hover:bg-lime/50",
  selected: "border-primary bg-primary text-white",
  booked: "border-transparent bg-gray-200 text-muted",
  university_course: "border-transparent bg-blue-100 text-blue-800",
  university_event: "border-transparent bg-indigo-100 text-indigo-800",
  maintenance: "border-transparent bg-amber-100 text-amber-900",
  past: "border-transparent bg-gray-100 text-gray-400",
  closed: "border-transparent bg-gray-100 text-gray-500",
  unavailable: "border-gray-200 bg-gray-100 text-gray-500",
};

const labels: Record<CellKey, string> = {
  free: "Liber",
  selected: "Ales",
  booked: "Ocupat",
  university_course: "Curs",
  university_event: "Eveniment",
  maintenance: "Mentenanță",
  past: "Trecut",
  closed: "Închis",
  unavailable: "Indisponibil",
};

/** Regula implicită (utilizatori): se poate alege doar un interval liber și rezervabil. */
const bookable = (slot: SlotCell) => slot.status === "free" && slot.bookable !== false;

function localTime(value: string, timezone: string) {
  return new Intl.DateTimeFormat("ro-RO", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

function dateLabel(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day, 12).toLocaleDateString("ro-RO", {
    weekday: "short",
    day: "numeric",
  });
}

export default function TimeGrid({ days, timezone, selectedStartTime, onSelect, canSelect = bookable, cellLabel }: Props) {
  const slotTimes = Array.from(
    new Set(days.flatMap((day) => day.slots.map((slot) => localTime(slot.startTime, timezone)))),
  ).sort();

  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[650px] grid-cols-[52px_repeat(7,minmax(72px,1fr))] gap-1 text-xs">
        <div />
        {days.map((day) => (
          <div key={day.date} className="pb-1 text-center font-medium capitalize text-muted">
            {dateLabel(day.date)}
          </div>
        ))}

        {slotTimes.map((time) => (
          <Fragment key={time}>
            <div className="flex items-center text-muted">{time}</div>
            {days.map((day) => {
              const slot = day.slots.find((item) => localTime(item.startTime, timezone) === time);
              if (!slot) return <div key={`${day.date}-${time}`} aria-hidden="true" />;

              const isSelected = selectedStartTime === slot.startTime;
              const selectable = canSelect(slot);
              const key: CellKey = isSelected
                ? "selected"
                : slot.status === "free" && !bookable(slot) && !selectable
                  ? "unavailable"
                  : slot.status;
              const statusLabel = cellLabel?.(slot) ?? (slot.bookedByMe ? "Rezervarea ta" : labels[key]);
              const ariaLabel = `${dateLabel(day.date)}, ${time}, ${statusLabel}${slot.label ? `, ${slot.label}` : ""}`;
              // Un interval ocupat sau blocat care se poate apăsa (administrator) primește
              // cursorul de click; unul care nu se poate apăsa, cursorul „interzis”.
              const cursor = !selectable && !isSelected ? "cursor-not-allowed" : key === "free" || isSelected ? "" : "cursor-pointer hover:brightness-95";

              return (
                <button
                  key={`${day.date}-${slot.startTime}`}
                  type="button"
                  disabled={!selectable && !isSelected}
                  aria-label={ariaLabel}
                  aria-pressed={isSelected}
                  title={slot.waitlistAvailable ? "Lista de așteptare este disponibilă" : slot.label ?? undefined}
                  onClick={() => onSelect(day.date, slot)}
                  className={`min-h-10 rounded border px-1 text-[10px] leading-tight break-words ${styles[key]} ${cursor}`}
                >
                  {statusLabel}
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** Legenda calendarului (aceeași pentru utilizatori și administrator). */
export function TimeGridLegend() {
  return (
    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-gray-100 pt-4 text-xs text-muted">
      <span><i className="mr-1 inline-block h-3 w-3 rounded border border-gray-300 bg-white" />Liber</span>
      <span><i className="mr-1 inline-block h-3 w-3 rounded bg-primary" />Selectat</span>
      <span><i className="mr-1 inline-block h-3 w-3 rounded bg-gray-200" />Ocupat</span>
      <span><i className="mr-1 inline-block h-3 w-3 rounded bg-blue-100" />Activitate USV</span>
      <span><i className="mr-1 inline-block h-3 w-3 rounded bg-amber-100" />Mentenanță</span>
    </div>
  );
}
