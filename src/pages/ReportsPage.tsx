import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  getMyReports,
  getReportPhoto,
  photoProblem,
  reportErrorText,
  uploadReportPhoto,
  type FacilityReport,
  type ReportStatus,
} from "../api/reports";
import ReportFormDialog from "../components/reports/ReportFormDialog";

// Pagina „Sesizări” (KAN-110): sesizările mele, cu starea și răspunsul administratorului,
// plus „Sesizare nouă” (formularul cu fotografie opțională). Din pagina unei facilități,
// /sesizari?facilitate={id} deschide direct formularul pentru acea facilitate.

const TIMEZONE = "Europe/Bucharest";

const FILTERS: Array<{ key: ReportStatus | null; label: string }> = [
  { key: null, label: "Toate" },
  { key: "new", label: "Noi" },
  { key: "in_progress", label: "În lucru" },
  { key: "resolved", label: "Rezolvate" },
];

const STATUS: Record<ReportStatus, { label: string; className: string; hint: string }> = {
  new: { label: "Nouă", className: "bg-amber-50 text-amber-900", hint: "Trimisă; administratorul nu a preluat-o încă." },
  in_progress: { label: "În lucru", className: "bg-blue-50 text-blue-800", hint: "Administratorul se ocupă de ea." },
  resolved: { label: "Rezolvată", className: "bg-[#e3f0ee] text-primary", hint: "Problema a fost rezolvată." },
};

const dateTime = (iso: string) =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: TIMEZONE, day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );

/** Fotografia unei sesizări: se încarcă la cerere (are nevoie de token) și se afișează din memorie. */
function ReportPhoto({ reportId }: { reportId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const show = async () => {
    setState("loading");
    try {
      setUrl(URL.createObjectURL(await getReportPhoto(reportId)));
      setState("idle");
    } catch {
      setState("error");
    }
  };

  if (url) return <img src={url} alt="Fotografia sesizării" className="mt-3 max-h-64 rounded-lg border border-black/10 object-contain" />;
  return (
    <button
      type="button"
      disabled={state === "loading"}
      onClick={() => void show()}
      className="mt-3 text-[13px] font-semibold text-primary hover:underline disabled:opacity-50"
    >
      {state === "loading" ? "Se încarcă fotografia…" : state === "error" ? "Fotografia nu s-a încărcat. Încearcă din nou" : "Vezi fotografia"}
    </button>
  );
}

export default function ReportsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedFacility = searchParams.get("facilitate");
  const [filter, setFilter] = useState<ReportStatus | null>(null);
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [load, setLoad] = useState<{ key: string; items: FacilityReport[]; totalPages: number; error: string | null } | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [result, setResult] = useState<{ text: string; error?: boolean } | null>(null);
  // Sesizarea căreia i se adaugă acum o fotografie (din listă).
  const [uploadingFor, setUploadingFor] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pendingPhotoFor = useRef<string | null>(null);

  const key = `${filter ?? "all"}:${page}:${version}`;

  useEffect(() => {
    const controller = new AbortController();
    getMyReports(filter, page, controller.signal)
      .then((r) => setLoad({ key, items: r.items, totalPages: r.totalPages, error: null }))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoad({ key, items: [], totalPages: 0, error: err instanceof Error ? err.message : "Sesizările nu au putut fi încărcate." });
        }
      });
    return () => controller.abort();
  }, [filter, page, key]);

  const current = load?.key === key ? load : null;
  const formVisible = formOpen || Boolean(linkedFacility);

  const closeForm = () => {
    setFormOpen(false);
    if (linkedFacility) setSearchParams({}, { replace: true });
  };

  /** Fotografia adăugată din listă (doar la o sesizare nouă, fără fotografie). */
  const addPhoto = async (file: File | undefined) => {
    const id = pendingPhotoFor.current;
    if (fileInput.current) fileInput.current.value = "";
    if (!file || !id) return;
    const problem = photoProblem(file);
    if (problem) {
      setResult({ text: problem, error: true });
      return;
    }
    setUploadingFor(id);
    setResult(null);
    try {
      await uploadReportPhoto(id, file);
      setResult({ text: "Fotografia a fost adăugată." });
      setVersion((v) => v + 1);
    } catch (err) {
      setResult({ text: reportErrorText(err), error: true });
    } finally {
      setUploadingFor(null);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-primary">Ajută-ne să ținem baza în formă</p>
          <h1 className="mt-2 text-[38px] leading-tight font-normal tracking-tight text-heading">Sesizări</h1>
          <p className="mt-2 text-[15px] text-muted">
            Semnalează o problemă la o facilitate și urmărește ce răspunde administratorul.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setResult(null);
            setFormOpen(true);
          }}
          className="inline-flex h-11 items-center rounded-lg bg-primary px-[18px] text-[13px] font-semibold text-white hover:opacity-90"
        >
          Sesizare nouă
        </button>
      </div>

      {result && (
        <p
          role={result.error ? "alert" : "status"}
          className={`mt-6 rounded-xl px-4 py-3 text-sm ${result.error ? "bg-red-50 text-red-700" : "bg-[#e6f1ef] text-primary"}`}
        >
          {result.text}
        </p>
      )}

      <div role="tablist" className="mt-8 flex gap-8 overflow-x-auto overflow-y-hidden border-b border-black/10">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            type="button"
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => {
              setFilter(f.key);
              setPage(1);
            }}
            className={`-mb-px whitespace-nowrap border-b-2 pb-3 text-[15px] ${
              filter === f.key ? "border-primary text-primary" : "border-transparent text-muted hover:text-heading"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Un singur câmp de fișier, ascuns, pentru „Adaugă fotografie” din orice card. */}
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => void addPhoto(event.target.files?.[0])}
      />

      <section className="mt-6 flex max-w-[860px] flex-col gap-3">
        {current?.error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
            Sesizările nu au putut fi încărcate: {current.error}
          </p>
        )}
        {!current && <p className="py-6 text-sm text-muted">Se încarcă sesizările…</p>}
        {current && !current.error && current.items.length === 0 && (
          <p className="rounded-2xl border border-black/10 bg-white p-6 text-sm text-muted">
            {filter ? "Nu ai sesizări cu această stare." : "Nu ai trimis încă nicio sesizare."}
          </p>
        )}
        {current?.items.map((r) => {
          const status = STATUS[r.status] ?? STATUS.new;
          return (
            <article key={r.id} className="rounded-2xl border border-black/10 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] text-muted">
                  <span className="font-semibold text-heading">{r.code}</span> · {r.facilityName} · {dateTime(r.createdAt)}
                </p>
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${status.className}`} title={status.hint}>
                  {status.label}
                </span>
              </div>
              {/* Textele vin de la server și sunt afișate ca text simplu. */}
              <p className="mt-3 whitespace-pre-line text-[14px] text-heading">{r.description}</p>

              {r.hasPhoto && <ReportPhoto reportId={r.id} />}
              {!r.hasPhoto && r.status === "new" && (
                <button
                  type="button"
                  disabled={uploadingFor !== null}
                  onClick={() => {
                    pendingPhotoFor.current = r.id;
                    fileInput.current?.click();
                  }}
                  className="mt-3 text-[13px] font-semibold text-primary hover:underline disabled:opacity-50"
                >
                  {uploadingFor === r.id ? "Se încarcă fotografia…" : "Adaugă fotografie"}
                </button>
              )}

              {r.adminNote ? (
                <div className="mt-4 rounded-xl bg-[#f3f8f7] px-4 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-primary">Răspunsul administratorului</p>
                  <p className="mt-1 whitespace-pre-line text-[13px] text-heading">{r.adminNote}</p>
                </div>
              ) : (
                <p className="mt-4 text-[12px] text-muted">{status.hint}</p>
              )}
              {r.resolvedAt && <p className="mt-2 text-[12px] text-muted">Rezolvată pe {dateTime(r.resolvedAt)}.</p>}
            </article>
          );
        })}

        {current && current.totalPages > 1 && (
          <div className="mt-2 flex justify-between text-[13px]">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="h-9 rounded-lg border border-black/10 bg-white px-3 font-semibold text-heading hover:bg-bg disabled:opacity-40"
            >
              ← Mai noi
            </button>
            <span className="self-center text-muted">
              Pagina {page} din {current.totalPages}
            </span>
            <button
              type="button"
              disabled={page >= current.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="h-9 rounded-lg border border-black/10 bg-white px-3 font-semibold text-heading hover:bg-bg disabled:opacity-40"
            >
              Mai vechi →
            </button>
          </div>
        )}
      </section>

      <ReportFormDialog
        open={formVisible}
        initialFacilityId={linkedFacility}
        onClose={closeForm}
        onSent={(report, photoError) => {
          closeForm();
          setFilter(null);
          setPage(1);
          setVersion((v) => v + 1);
          setResult(
            photoError
              ? { text: `Sesizarea ${report.code} a fost trimisă, dar fotografia nu: ${photoError} O poți adăuga din listă.`, error: true }
              : { text: `Sesizarea ${report.code} a fost trimisă. Administratorul o vede acum; răspunsul apare aici.` },
          );
        }}
      />
    </>
  );
}
