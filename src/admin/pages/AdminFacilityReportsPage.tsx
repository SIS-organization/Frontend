// Pagina „Sesizări” (/admin/sesizari): problemele semnalate de utilizatori despre facilități (KAN-109).
//
//   - file pe stări, cu numărul fiecăreia: Toate · Noi · În lucru · Rezolvate;
//   - filtrul pe facilitate;
//   - tabelul: cod, facilitate, autor, descrierea (pe scurt), dacă are fotografie, momentul, starea;
//   - „Deschide” arată fereastra sesizării (FacilityReportDialog): descrierea completă, fotografia,
//     răspunsul pentru autor și schimbarea stării (autorul primește notificare).
// Datele vin din GET /admin/facility-reports (cele mai noi primele, cu totalurile pe stări).
// Fila, facilitatea și pagina stau în adresă (?stare=&facilitate=&pagina=), verificate înainte de folosire.

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import { useAuth } from "../../context/useAuth";
import { ID_PATTERN } from "../activityForm";
import {
  getFacilityKinds,
  getFacilityReports,
  type FacilityKind,
  type FacilityReport,
  type FacilityReportsPage,
  type ReportStatus,
} from "../api";
import { ROLE_LABEL } from "../bookingText";
import { Card, Select, secondaryButton } from "../components/ActivityForm";
import FacilityReportDialog from "../components/FacilityReportDialog";
import Pagination from "../components/Pagination";
import { REPORT_STATUS } from "../reportText";
import { bucharestParts, formatClock, formatDayMonth } from "../time";

const PAGE_SIZE = 20;
const th = "px-3 py-2.5 text-[10px] font-semibold tracking-wide text-muted uppercase";

/** Filele: valoarea din adresă (?stare=) → starea din contract. */
const TABS: { param: string | null; status: ReportStatus | null; label: string }[] = [
  { param: null, status: null, label: "Toate" },
  { param: "noi", status: "new", label: "Noi" },
  { param: "in-lucru", status: "in_progress", label: "În lucru" },
  { param: "rezolvate", status: "resolved", label: "Rezolvate" },
];

/** Mesajul pentru administrator, după eroarea primită de la server. */
function describeError(error: unknown) {
  if (error instanceof ApiError && error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
  if (error instanceof ApiError && (error.status === 404 || error.status === 501)) return "Serverul nu oferă încă sesizările.";
  return error instanceof Error ? error.message : "Sesizările nu au putut fi încărcate.";
}

/** Descrierea pe un rând (textul complet e în fereastra sesizării). */
function excerpt(text: string, limit = 90) {
  const single = text.replace(/\s+/g, " ");
  return single.length > limit ? `${single.slice(0, limit - 1)}…` : single;
}

export default function AdminFacilityReportsPage() {
  const { logout } = useAuth();
  const [params, setParams] = useSearchParams();

  const tab = TABS.find((t) => t.param !== null && t.param === params.get("stare")) ?? TABS[0];
  const rawFacility = params.get("facilitate");
  const facilityId = rawFacility && ID_PATTERN.test(rawFacility) ? rawFacility : null;
  const rawPage = Number(params.get("pagina") ?? 1);
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 1000 ? rawPage : 1;

  const [facilities, setFacilities] = useState<FacilityKind[]>([]);
  const [reload, setReload] = useState(0);
  const requestKey = JSON.stringify([tab.status, facilityId, page, reload]);
  const [result, setResult] = useState<{ key: string; data: FacilityReportsPage | null; error: string | null } | null>(null);
  const [open, setOpen] = useState<FacilityReport | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /** Schimbă filtrele din adresă; orice filtru nou duce la pagina 1. */
  const setFilters = (next: Record<string, string | null>, keepPage = false) => {
    setParams(
      (current) => {
        const search = new URLSearchParams(current);
        for (const [key, value] of Object.entries(next)) {
          if (value) search.set(key, value);
          else search.delete(key);
        }
        if (!keepPage) search.delete("pagina");
        return search;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    const controller = new AbortController();
    getFacilityKinds(controller.signal)
      .then(setFacilities)
      .catch((err: unknown) => {
        if (!controller.signal.aborted && err instanceof ApiError && err.status === 401) logout();
      });
    return () => controller.abort();
  }, [logout]);

  // Pagina curentă de sesizări, la fiecare schimbare de filă, filtru sau pagină.
  useEffect(() => {
    const controller = new AbortController();
    getFacilityReports({ status: tab.status, facilityId, page, pageSize: PAGE_SIZE }, controller.signal)
      .then((data) => setResult({ key: requestKey, data, error: null }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) logout();
        else setResult({ key: requestKey, data: null, error: describeError(err) });
      });
    return () => controller.abort();
    // `requestKey` conține deja toate valorile folosite mai sus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, logout]);

  const current = result && result.key === requestKey ? result : null;
  const shown = current ?? result;
  const data = shown?.data ?? null;
  const loading = !current;
  const allCount = data ? data.totals.new + data.totals.in_progress + data.totals.resolved : null;
  const countFor = (status: ReportStatus | null) => (data ? (status ? data.totals[status] : allCount) : null);

  return (
    <>
      <div className="flex flex-col items-start gap-4 md:flex-row md:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="text-[11px] font-bold text-primary">ADMINISTRATORUL BAZEI SPORTIVE</p>
          <h1 className="text-[28px] leading-[1.16] text-heading">Sesizări</h1>
          <p className="max-w-[710px] text-[13px] leading-normal text-muted">
            Problemele semnalate de utilizatori despre facilități: preia-le în lucru, răspunde autorului și marchează-le
            rezolvate.
          </p>
        </div>
      </div>

      {notice && (
        <p role="status" className="rounded-lg bg-[#e7f2ef] px-4 py-3 text-sm text-primary">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Starea sesizărilor">
          {TABS.map((t) => {
            const active = t.param === tab.param;
            const n = countFor(t.status);
            return (
              <button
                key={t.label}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilters({ stare: t.param })}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                  active ? "border-primary bg-primary text-white" : "border-[#dde5e2] bg-white text-heading hover:bg-bg"
                }`}
              >
                {t.label}
                {n !== null && ` · ${n}`}
              </button>
            );
          })}
        </div>
        <div className="ml-auto w-60 [&_select]:h-10">
          <Select aria-label="Facilitatea" value={facilityId ?? ""} onChange={(e) => setFilters({ facilitate: e.target.value || null })}>
            <option value="">Toate facilitățile</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <Card className="flex flex-col gap-4 p-5">
        {shown?.error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
            {shown.error}
            <button type="button" className={secondaryButton} onClick={() => setReload((n) => n + 1)}>
              Reîncearcă
            </button>
          </div>
        )}

        {/* Textele vin de la utilizatori; React le afișează ca text simplu (fără HTML). */}
        <div className={`overflow-x-auto ${loading && data ? "opacity-50" : ""}`} aria-busy={loading}>
          {!data && !shown?.error && <p className="py-10 text-center text-sm text-muted">Se încarcă sesizările…</p>}
          {data && data.items.length === 0 && (
            <p className="py-10 text-center text-sm text-muted">
              {tab.status ? `Nu există sesizări „${REPORT_STATUS[tab.status].label.toLowerCase()}”.` : "Nu există sesizări."}
            </p>
          )}
          {data && data.items.length > 0 && (
            <table className="w-full min-w-[960px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-[#eef3f1]">
                  <th scope="col" className={th}>Cod</th>
                  <th scope="col" className={th}>Facilitate</th>
                  <th scope="col" className={th}>Autor</th>
                  <th scope="col" className={th}>Descriere</th>
                  <th scope="col" className={th}>Trimisă</th>
                  <th scope="col" className={th}>Stare</th>
                  <th scope="col" className={`${th} text-right`}>Acțiune</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id} className="border-b border-[#eef3f1] align-top last:border-0">
                    <td className="px-3 py-3 font-semibold whitespace-nowrap text-heading">{r.code}</td>
                    <td className="px-3 py-3 text-heading">{r.facilityName}</td>
                    <td className="px-3 py-3">
                      <span className="block text-heading">{r.reporter?.name ?? "—"}</span>
                      {r.reporter?.role && <span className="text-xs text-muted">{ROLE_LABEL[r.reporter.role] ?? r.reporter.role}</span>}
                    </td>
                    <td className="max-w-[340px] px-3 py-3 text-heading">
                      {excerpt(r.description)}
                      {r.hasPhoto && <span className="mt-1 block text-xs font-semibold text-primary">Cu fotografie</span>}
                      {r.adminNote && <span className="mt-1 block truncate text-xs text-muted">Răspuns: {r.adminNote}</span>}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-heading">
                      {formatDayMonth(bucharestParts(r.createdAt).date)}
                      <span className="block text-xs text-muted">{formatClock(r.createdAt)}</span>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap ${REPORT_STATUS[r.status].tone}`}>
                        {REPORT_STATUS[r.status].label}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setNotice(null);
                          setOpen(r);
                        }}
                        aria-label={`Deschide sesizarea ${r.code}`}
                        className="rounded-[7px] bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                      >
                        Deschide
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {data && (
        <Pagination
          page={data.page}
          totalPages={data.totalPages}
          totalItems={data.totalItems}
          shown={data.items.length}
          loading={loading}
          onPage={(n) => setFilters({ pagina: n > 1 ? String(n) : null }, true)}
        />
      )}

      {open && (
        <FacilityReportDialog
          report={open}
          onClose={() => setOpen(null)}
          onUnauthorized={logout}
          onUpdated={(updated, statusChanged) => {
            setOpen(null);
            setNotice(
              statusChanged
                ? `Sesizarea ${updated.code} este acum „${REPORT_STATUS[updated.status].label}”. Autorul a fost anunțat în aplicație și pe e-mail.`
                : `Răspunsul pentru sesizarea ${updated.code} a fost salvat.`,
            );
            setReload((n) => n + 1);
          }}
        />
      )}
    </>
  );
}
