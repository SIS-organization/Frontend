// Pagina „Plăți” (/admin/plati): toate plățile campusului, nu doar cea a unei rezervări.
//
//   - totalurile pentru filtrele alese: încasat, rambursat, net (toate paginile);
//   - filtrele: luna (ziua creării plății), starea, facilitatea și căutarea după nume,
//     cod de rezervare (USV-…) sau număr de chitanță (CH-…);
//   - tabelul: momentul, rezervarea, titularul, facilitatea și intervalul, tariful, suma,
//     starea și chitanța; „Detalii” deschide fereastra plății (rambursare, istoric);
//   - exportul lunii alese (cu starea și facilitatea) ca CSV, Excel sau PDF.
// Datele vin din GET /admin/payments (cele mai noi primele) și GET /admin/payments/export.
// Filtrele stau în adresă (?luna=&stare=&facilitate=&cauta=&pagina=), verificate înainte de folosire.

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import { useAuth } from "../../context/useAuth";
import { ChevronDownIcon } from "../AdminIcons";
import { ID_PATTERN } from "../activityForm";
import {
  SEARCH_MAX,
  exportPayments,
  getAdminPaymentsPage,
  getFacilityKinds,
  type FacilityKind,
  type PaymentExportFormat,
  type PaymentStatus,
  type PaymentsPage,
} from "../api";
import { PAYMENT_STATUS, PRICE_TIER_LABEL, ROLE_LABEL, lei } from "../bookingText";
import { Card, Select, input, secondaryButton } from "../components/ActivityForm";
import Pagination from "../components/Pagination";
import PaymentDetailsDialog from "../components/PaymentDetailsDialog";
import { saveFile } from "../download";
import { bucharestParts, formatClock, formatDayMonth, formatTimeRange, shiftDate, todayInBucharest } from "../time";

const PAGE_SIZE = 20;
// Pauza după tastare înainte de căutare (nu trimitem o cerere la fiecare literă).
const SEARCH_DELAY = 350;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const th = "px-3 py-2.5 text-[10px] font-semibold tracking-wide text-muted uppercase";

/** Stările din filtru: valoarea din adresă (?stare=) → starea din contract. */
const STATUS_FILTERS: { param: string; status: PaymentStatus }[] = [
  { param: "incasate", status: "succeeded" },
  { param: "in-asteptare", status: "pending" },
  { param: "refuzate", status: "failed" },
  { param: "rambursate", status: "refunded" },
  { param: "expirate", status: "expired" },
  { param: "anulate", status: "cancelled" },
];

/** Butoanele de export (CSV este cel mai des folosit, în Excel). */
const FORMATS: { format: PaymentExportFormat; label: string }[] = [
  { format: "csv", label: "CSV" },
  { format: "xlsx", label: "Excel" },
  { format: "pdf", label: "PDF" },
];

/** Prima și ultima zi a lunii („2026-12” → 2026-12-01 … 2026-12-31). */
function monthRange(month: string): { from: string; to: string } {
  const next = shiftDate(`${month}-28`, 4).slice(0, 7); // 28 + 4 zile = sigur luna următoare
  return { from: `${month}-01`, to: shiftDate(`${next}-01`, -1) };
}

/** „decembrie 2026” */
function monthName(month: string): string {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString("ro-RO", { timeZone: "UTC", month: "long", year: "numeric" });
}

/** Mesajul pentru administrator, după eroarea primită de la server. */
function describeError(error: unknown) {
  if (error instanceof ApiError && error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
  if (error instanceof ApiError && (error.status === 404 || error.status === 501)) return "Serverul nu oferă încă lista plăților.";
  return error instanceof Error ? error.message : "Plățile nu au putut fi încărcate.";
}

export default function AdminPaymentsPage() {
  const { logout } = useAuth();
  const [params, setParams] = useSearchParams();

  // Filtrele aplicate, din adresă (verificate; orice valoare nepermisă este ignorată).
  const rawMonth = params.get("luna");
  const month = rawMonth && MONTH.test(rawMonth) ? rawMonth : todayInBucharest().slice(0, 7);
  const status = STATUS_FILTERS.find((s) => s.param === params.get("stare"))?.status ?? null;
  const rawFacility = params.get("facilitate");
  const facilityId = rawFacility && ID_PATTERN.test(rawFacility) ? rawFacility : null;
  const q = (params.get("cauta") ?? "").slice(0, SEARCH_MAX);
  const rawPage = Number(params.get("pagina") ?? 1);
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 1000 ? rawPage : 1;

  const [facilities, setFacilities] = useState<FacilityKind[]>([]);
  const [searchText, setSearchText] = useState(q);
  // Textul din câmp urmează adresa când aceasta se schimbă din altă parte (ex. „Înapoi”).
  const [syncedQ, setSyncedQ] = useState(q);
  if (q !== syncedQ) {
    setSyncedQ(q);
    setSearchText(q);
  }
  const [reload, setReload] = useState(0);
  const requestKey = JSON.stringify([month, status, facilityId, q, page, reload]);
  const [result, setResult] = useState<{ key: string; data: PaymentsPage | null; error: string | null } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [exporting, setExporting] = useState<PaymentExportFormat | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  /** Schimbă filtrele din adresă; orice filtru nou duce la pagina 1. */
  const setFilters = useCallback(
    (next: Record<string, string | null>, keepPage = false) => {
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
    },
    [setParams],
  );

  // Lista facilităților pentru filtru (o singură dată).
  useEffect(() => {
    const controller = new AbortController();
    getFacilityKinds(controller.signal)
      .then(setFacilities)
      .catch((err: unknown) => {
        if (!controller.signal.aborted && err instanceof ApiError && err.status === 401) logout();
      });
    return () => controller.abort();
  }, [logout]);

  // Căutarea: după o scurtă pauză în tastare, textul ajunge în adresă (și declanșează cererea).
  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed === q) return;
    const timer = window.setTimeout(() => setFilters({ cauta: trimmed || null }), SEARCH_DELAY);
    return () => window.clearTimeout(timer);
  }, [searchText, q, setFilters]);

  // Pagina curentă de plăți, la orice schimbare de filtru sau pagină (și după o rambursare).
  useEffect(() => {
    const controller = new AbortController();
    getAdminPaymentsPage({ ...monthRange(month), status, facilityId, q, page, pageSize: PAGE_SIZE }, controller.signal)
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

  /** Exportul lunii alese, cu starea și facilitatea (căutarea nu se aplică exportului). */
  const download = async (format: PaymentExportFormat) => {
    if (exporting) return;
    setExporting(format);
    setExportError(null);
    try {
      const range = monthRange(month);
      const file = await exportPayments({ ...range, status, facilityId }, format);
      saveFile(file.blob, file.filename ?? `plati-${range.from}-${range.to}.${format}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) logout();
      else setExportError(err instanceof Error ? err.message : "Exportul nu a reușit.");
    } finally {
      setExporting(null);
    }
  };

  const current = result && result.key === requestKey ? result : null;
  // Cât se încarcă pagina nouă, păstrăm vizibilă lista anterioară (estompată).
  const shown = current ?? result;
  const data = shown?.data ?? null;
  const loading = !current;
  const statusParam = STATUS_FILTERS.find((s) => s.status === status)?.param ?? "";

  return (
    <>
      <div className="flex flex-col items-start gap-4 md:flex-row md:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="text-[11px] font-bold text-primary">ADMINISTRATORUL BAZEI SPORTIVE</p>
          <h1 className="text-[28px] leading-[1.16] text-heading">Plăți</h1>
          <p className="max-w-[710px] text-[13px] leading-normal text-muted">
            Toate plățile rezervărilor: încasări, plăți în așteptare sau refuzate și rambursări. Deschide o plată pentru
            detalii, istoric sau rambursare.
          </p>
        </div>
      </div>

      {/* Totalurile pentru filtrele aplicate (toate paginile). */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="flex flex-col gap-2 px-4 py-3">
          <p className="text-xs text-muted">Încasat</p>
          <p className="text-[24px] leading-none text-heading">{data ? lei(data.totals.collected) : "—"}</p>
        </Card>
        <Card className="flex flex-col gap-2 px-4 py-3">
          <p className="text-xs text-muted">Rambursat</p>
          <p className="text-[24px] leading-none text-[#ac443c]">
            {data ? (data.totals.refunded > 0 ? `− ${lei(data.totals.refunded)}` : lei(0)) : "—"}
          </p>
        </Card>
        <Card className="flex flex-col gap-2 bg-[#e7f2ef] px-4 py-3">
          <p className="text-xs text-primary">Net</p>
          <p className="text-[24px] leading-none font-semibold text-primary">{data ? lei(data.totals.net) : "—"}</p>
        </Card>
      </div>

      {/* Filtrele: se aplică imediat (căutarea, după o scurtă pauză). */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted">Luna</span>
          <label className={`${secondaryButton} relative h-10 cursor-pointer gap-2`}>
            {monthName(month)}
            <ChevronDownIcon className="size-3.5" />
            <input
              type="month"
              aria-label="Luna plăților"
              value={month}
              onClick={(event) => {
                try {
                  event.currentTarget.showPicker();
                } catch {
                  // browsere fără showPicker: câmpul rămâne utilizabil de la tastatură
                }
              }}
              onChange={(event) => {
                if (MONTH.test(event.target.value)) setFilters({ luna: event.target.value });
              }}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        </div>
        <div className="flex min-w-[240px] flex-[2] flex-col gap-1.5">
          <label htmlFor="payments-search" className="text-xs font-semibold text-muted">
            Caută
          </label>
          <input
            id="payments-search"
            type="search"
            className={input}
            value={searchText}
            maxLength={SEARCH_MAX}
            placeholder="Nume, cod rezervare (USV-…) sau chitanță (CH-…)"
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>
        <div className="flex min-w-[160px] flex-1 flex-col gap-1.5">
          <label htmlFor="payments-status" className="text-xs font-semibold text-muted">
            Stare
          </label>
          <Select id="payments-status" value={statusParam} onChange={(e) => setFilters({ stare: e.target.value || null })}>
            <option value="">Toate stările</option>
            {STATUS_FILTERS.map((s) => (
              <option key={s.param} value={s.param}>
                {PAYMENT_STATUS[s.status].label}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex min-w-[180px] flex-1 flex-col gap-1.5">
          <label htmlFor="payments-facility" className="text-xs font-semibold text-muted">
            Facilitate
          </label>
          <Select id="payments-facility" value={facilityId ?? ""} onChange={(e) => setFilters({ facilitate: e.target.value || null })}>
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted">
            Plățile create în {monthName(month)}, cele mai noi primele. Exportul conține date personale.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-muted">Exportă:</span>
            {FORMATS.map(({ format, label }) => (
              <button
                key={format}
                type="button"
                disabled={exporting !== null}
                onClick={() => void download(format)}
                className={`${secondaryButton} disabled:cursor-not-allowed disabled:opacity-50`}
              >
                {exporting === format ? "Se exportă…" : label}
              </button>
            ))}
          </div>
        </div>

        {exportError && (
          <p role="alert" className="rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
            {exportError}
          </p>
        )}
        {shown?.error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
            {shown.error}
            <button type="button" className={secondaryButton} onClick={() => setReload((n) => n + 1)}>
              Reîncearcă
            </button>
          </div>
        )}

        <div className={`overflow-x-auto ${loading && data ? "opacity-50" : ""}`} aria-busy={loading}>
          {!data && !shown?.error && <p className="py-10 text-center text-sm text-muted">Se încarcă plățile…</p>}
          {data && data.items.length === 0 && (
            <p className="py-10 text-center text-sm text-muted">Nicio plată pentru filtrele alese.</p>
          )}
          {data && data.items.length > 0 && (
            <table className="w-full min-w-[1080px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-[#eef3f1]">
                  <th scope="col" className={th}>Creată</th>
                  <th scope="col" className={th}>Rezervare</th>
                  <th scope="col" className={th}>Titular</th>
                  <th scope="col" className={th}>Facilitate și interval</th>
                  <th scope="col" className={th}>Sumă</th>
                  <th scope="col" className={th}>Stare</th>
                  <th scope="col" className={th}>Chitanță</th>
                  <th scope="col" className={`${th} text-right`}>Acțiune</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.id} className="border-b border-[#eef3f1] align-top last:border-0">
                    <td className="px-3 py-3 whitespace-nowrap text-heading">
                      {p.createdAt ? (
                        <>
                          {formatDayMonth(bucharestParts(p.createdAt).date)}
                          <span className="block text-xs text-muted">{formatClock(p.createdAt)}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-3 font-semibold whitespace-nowrap text-heading">{p.bookingCode ?? "—"}</td>
                    <td className="px-3 py-3">
                      <span className="block text-heading">{p.userName ?? "—"}</span>
                      {p.userRole && <span className="text-xs text-muted">{ROLE_LABEL[p.userRole] ?? p.userRole}</span>}
                    </td>
                    <td className="px-3 py-3">
                      <span className="block text-heading">{p.facilityName ?? "—"}</span>
                      {p.startTime && p.endTime && (
                        <span className="text-xs text-muted">
                          {formatDayMonth(bucharestParts(p.startTime).date)} · {formatTimeRange(p.startTime, p.endTime)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className="block font-semibold text-heading">{lei(p.amount)}</span>
                      {p.priceTier && <span className="text-xs text-muted">{PRICE_TIER_LABEL[p.priceTier]}</span>}
                      {p.refundedAmount !== null && p.refundedAmount > 0 && (
                        <span className="block text-xs text-[#ac443c]">rambursat {lei(p.refundedAmount)}</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span className={`rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap ${PAYMENT_STATUS[p.status].tone}`}>
                        {PAYMENT_STATUS[p.status].label}
                      </span>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-heading">{p.receiptNumber ?? "—"}</td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setOpenId(p.id)}
                        aria-label={`Detaliile plății rezervării ${p.bookingCode ?? p.id}`}
                        className="rounded-[7px] bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                      >
                        Detalii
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

      {openId && (
        <PaymentDetailsDialog
          paymentId={openId}
          onClose={() => setOpenId(null)}
          onUnauthorized={logout}
          onRefunded={() => setReload((n) => n + 1)}
        />
      )}
    </>
  );
}
