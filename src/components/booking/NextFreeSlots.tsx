import { useEffect, useState } from "react";
import { getNextFreeSlots } from "../../api/catalog";
import type { TimeSlot } from "../../api/facilities";

// Cardul „Următoarele intervale libere” de pe pagina unei facilități
// (GET /facilities/{id}/next-free-slots): primele 5 intervale pe care le poți rezerva
// în următoarele 14 zile. Un clic pe interval deschide direct rezervarea lui.

type Props = {
  facilityId: string;
  timezone: string;
  /** Se schimbă după o rezervare, ca lista să se recitească. */
  version: number;
  onPick: (slot: TimeSlot) => void;
};

export default function NextFreeSlots({ facilityId, timezone, version, onPick }: Props) {
  const [load, setLoad] = useState<{ key: string; slots: TimeSlot[]; error: boolean } | null>(null);
  const key = `${facilityId}:${version}`;

  useEffect(() => {
    const controller = new AbortController();
    getNextFreeSlots(facilityId, 5, controller.signal)
      .then((slots) => setLoad({ key, slots, error: false }))
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ key, slots: [], error: true });
      });
    return () => controller.abort();
  }, [facilityId, key]);

  const current = load?.key === key ? load : null;
  const day = (iso: string) =>
    new Intl.DateTimeFormat("ro-RO", { timeZone: timezone, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
  const clock = (iso: string) =>
    new Intl.DateTimeFormat("ro-RO", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="mb-2 font-semibold">Următoarele intervale libere</h2>
      {!current && <p className="text-sm text-muted">Se caută intervale…</p>}
      {current?.error && <p className="text-sm text-muted">Intervalele libere nu au putut fi încărcate.</p>}
      {current && !current.error && current.slots.length === 0 && (
        <p className="text-sm text-muted">Niciun interval liber în următoarele 14 zile. Încearcă lista de așteptare.</p>
      )}
      {current && current.slots.length > 0 && (
        <>
          <ul className="flex flex-col gap-1.5">
            {current.slots.map((slot) => (
              <li key={slot.startTime}>
                <button
                  type="button"
                  onClick={() => onPick(slot)}
                  className="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2 text-left text-sm hover:border-primary hover:bg-lime/30"
                >
                  <span className="capitalize text-muted">{day(slot.startTime)}</span>
                  <span className="font-semibold text-heading">
                    {clock(slot.startTime)}–{clock(slot.endTime)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">Apasă un interval ca să-l rezervi.</p>
        </>
      )}
    </div>
  );
}
