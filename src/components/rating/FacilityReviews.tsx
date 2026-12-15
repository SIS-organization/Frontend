import { useEffect, useState } from "react";
import { formatAverage, getFacilityReviews, type FacilityReview, type RatingSummary } from "../../api/ratings";
import { Stars } from "./Stars";

// Secțiunea „Evaluări” de pe pagina unei facilități (GET /facilities/{id}/ratings):
// media, numărul evaluărilor și cele mai noi evaluări (nota, comentariul, data), fără
// numele autorilor. „Mai multe evaluări” încarcă pagina următoare.

const dateLabel = (iso: string) =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "numeric", month: "long", year: "numeric" }).format(
    new Date(iso),
  );

type Loaded = { facilityId: string; summary: RatingSummary; items: FacilityReview[]; page: number; totalPages: number };

export default function FacilityReviews({ facilityId }: { facilityId: string }) {
  const [load, setLoad] = useState<Loaded | null>(null);
  const [error, setError] = useState<{ facilityId: string; text: string } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getFacilityReviews(facilityId, 1, controller.signal)
      .then((result) => setLoad({ facilityId, ...result }))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError({ facilityId, text: err instanceof Error ? err.message : "Evaluările nu au putut fi încărcate." });
        }
      });
    return () => controller.abort();
  }, [facilityId]);

  const current = load?.facilityId === facilityId ? load : null;
  const currentError = error?.facilityId === facilityId ? error.text : null;

  const more = async () => {
    if (!current || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await getFacilityReviews(facilityId, current.page + 1);
      setLoad({ ...current, items: [...current.items, ...next.items], page: next.page, totalPages: next.totalPages });
    } catch {
      setError({ facilityId, text: "Evaluările mai vechi nu au putut fi încărcate." });
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section aria-label="Evaluări" className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Evaluări</h2>
        {current && current.summary.average !== null && (
          <p className="flex items-center gap-2 text-sm">
            <span className="text-2xl font-semibold text-heading">{formatAverage(current.summary.average)}</span>
            <Stars value={current.summary.average} />
            <span className="text-muted">
              {current.summary.count === 1 ? "o evaluare" : `${current.summary.count} evaluări`}
            </span>
          </p>
        )}
      </div>

      {currentError && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {currentError}
        </p>
      )}
      {!current && !currentError && <p className="mt-3 text-sm text-muted">Se încarcă evaluările…</p>}
      {current && current.items.length === 0 && (
        <p className="mt-3 text-sm text-muted">
          Nicio evaluare încă. După o rezervare încheiată, o poți evalua din „Programările mele” → Istoric.
        </p>
      )}
      {current && current.items.length > 0 && (
        <ul className="mt-3 divide-y divide-gray-100">
          {current.items.map((review, index) => (
            <li key={`${review.createdAt}-${index}`} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <Stars value={review.score} />
                <span className="text-[12px] text-muted">{dateLabel(review.createdAt)}</span>
              </div>
              {/* Comentariul vine de la alți utilizatori: afișat doar ca text simplu. */}
              {review.comment && <p className="mt-1.5 whitespace-pre-line text-sm text-heading">{review.comment}</p>}
            </li>
          ))}
        </ul>
      )}
      {current && current.page < current.totalPages && (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => void more()}
          className="mt-2 text-sm font-semibold text-primary hover:underline disabled:opacity-50"
        >
          {loadingMore ? "Se încarcă…" : "Mai multe evaluări"}
        </button>
      )}
    </section>
  );
}
