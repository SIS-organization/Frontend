// Pagina „Rapoarte” (Figma: „Rapoarte · Activitate și export · Desktop”).
//
// Raportul de activitate pe o lună (și, opțional, o facilitate), conform Swagger:
//   GET /admin/reports/summary  → indicatorii, distribuția pe facilități, mentenanța
//   GET /admin/reports/export   → același raport ca fișier PDF, CSV sau XLSX
//   GET /facilities             → lista pentru filtrul „Toate facilitățile”
// Blocul „Încasări” are și graficele încasărilor (RevenueChart, KAN-114).
// Dedesubt, „Gradul de ocupare” (OccupancySection, GET /admin/reports/occupancy, aceleași
// filtre) și „Raportul lunar pe e-mail” (MonthlyReportSection): istoricul trimiterilor
// automate și „Trimite-mi acum” (GET /admin/reports/monthly, POST .../send-now).
// Raportul conține doar numere agregate, fără informații personale.
//
// Filtrele stau în adresă (?luna=2026-10&facilitate=...), ca pagina să poată fi
// reîncărcată sau trimisă unui coleg; se aplică la „Aplică filtrele”.

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import { useAuth } from "../../context/useAuth";
import { ChevronDownIcon } from "../AdminIcons";
import {
  exportReport,
  getFacilityKinds,
  getReportSummary,
  type FacilityKind,
  type ReportFormat,
  type ReportSummary,
} from "../api";
import { Card, Select, primaryButton, secondaryButton } from "../components/ActivityForm";
import MonthlyReportSection from "../components/MonthlyReportSection";
import OccupancySection from "../components/OccupancySection";
import RevenueChart from "../components/RevenueChart";
import { lei } from "../bookingText";
import { saveFile } from "../download";
import { shiftDate, todayInBucharest } from "../time";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
// Forma acceptată pentru id-ul din adresă (UUID sau număr); orice altceva e ignorat.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Butoanele de export, în ordinea din Figma (PDF este butonul principal). */
const FORMATS: { format: ReportFormat; label: string; primary: boolean }[] = [
  { format: "pdf", label: "Descarcă PDF", primary: true },
  { format: "csv", label: "Descarcă CSV", primary: false },
  { format: "xlsx", label: "Descarcă XLSX", primary: false },
];

const th = "px-3 py-2.5 text-left text-[10px] font-semibold tracking-wide text-muted uppercase";
const td = "px-3 py-3 text-[13px]";

/** Prima și ultima zi a lunii („2026-10” → 2026-10-01 … 2026-10-31). */
function monthRange(month: string): { from: string; to: string } {
  const from = `${month}-01`;
  const next = shiftDate(`${month}-28`, 4).slice(0, 7); // 28 + 4 zile = sigur luna următoare
  return { from, to: shiftDate(`${next}-01`, -1) };
}

/** „octombrie 2026” */
function monthName(month: string): string {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString("ro-RO", { timeZone: "UTC", month: "long", year: "numeric" });
}

/** „1–31 octombrie 2026” */
function periodLabel(month: string): string {
  const { to } = monthRange(month);
  return `1–${Number(to.slice(8, 10))} ${monthName(month)}`;
}

/** Transformă o eroare de la server într-un mesaj pentru administrator. */
function describeError(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
  if (error instanceof ApiError && (error.status === 404 || error.status === 501)) return "Serverul nu oferă încă rapoartele.";
  return error instanceof Error ? error.message : "Raportul nu a putut fi încărcat.";
}

export default function AdminReportsPage() {
  const { logout } = useAuth();
  const [params, setParams] = useSearchParams();

  // Filtrele aplicate (din adresă, verificate) și cele alese în formular, încă neaplicate.
  const rawMonth = params.get("luna");
  const month = rawMonth && MONTH.test(rawMonth) ? rawMonth : todayInBucharest().slice(0, 7);
  const rawFacility = params.get("facilitate");
  const facilityId = rawFacility && ID_PATTERN.test(rawFacility) ? rawFacility : null;
  const [draft, setDraft] = useState({ month, facilityId });

  const [facilities, setFacilities] = useState<FacilityKind[]>([]);
  const [result, setResult] = useState<{ key: string; report: ReportSummary | null; error: string | null } | null>(null);
  // Formatul care se descarcă acum (null = niciun export în curs).
  const [exporting, setExporting] = useState<ReportFormat | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const requestKey = `${month}|${facilityId ?? ""}`;

  // Lista facilităților pentru filtru (o singură dată).
  useEffect(() => {
    const controller = new AbortController();
    getFacilityKinds(controller.signal)
      .then(setFacilities)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) logout();
      });
    return () => controller.abort();
  }, [logout]);

  // Raportul, la fiecare schimbare a filtrelor aplicate.
  useEffect(() => {
    const controller = new AbortController();
    getReportSummary({ ...monthRange(month), facilityId }, controller.signal)
      .then((report) => setResult({ key: requestKey, report, error: null }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) logout();
        else setResult({ key: requestKey, report: null, error: describeError(err) });
      });
    return () => controller.abort();
  }, [month, facilityId, requestKey, logout]);

  /** „Aplică filtrele”: filtrele alese ajung în adresă, iar raportul se reîncarcă. */
  const apply = () => {
    const search = new URLSearchParams(params);
    search.set("luna", draft.month);
    if (draft.facilityId) search.set("facilitate", draft.facilityId);
    else search.delete("facilitate");
    setExportError(null);
    setParams(search);
  };

  /** Descarcă raportul pentru filtrele aplicate (nu pentru cele încă neaplicate). */
  const download = async (format: ReportFormat) => {
    if (exporting) return;
    setExporting(format);
    setExportError(null);
    try {
      const range = monthRange(month);
      const file = await exportReport({ ...range, facilityId, format });
      saveFile(file.blob, file.filename ?? `raport-activitate-${range.from}-${range.to}.${format}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) logout();
      else setExportError(err instanceof Error ? err.message : "Exportul nu a reușit.");
    } finally {
      setExporting(null);
    }
  };

  const current = result && result.key === requestKey ? result : null;
  // Cât se încarcă raportul nou, păstrăm vizibil raportul anterior (estompat).
  const report = (current ?? result)?.report ?? null;
  const loading = !current;
  const error = current?.error ?? null;
  const maxTotal = Math.max(1, ...(report?.byFacility.map((r) => r.total) ?? []));
  const changed = draft.month !== month || draft.facilityId !== facilityId;

  const cards: [string, number | undefined][] = [
    ["Rezervări înregistrate", report?.totals.registered],
    ["Viitoare confirmate", report?.totals.upcomingConfirmed],
    ["Finalizate", report?.totals.completed],
    ["Anulate · mentenanță", report?.totals.cancelled],
  ];

  return (
    <>
      <div className="flex flex-col items-start gap-4 md:flex-row md:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="text-[11px] font-bold text-primary">ADMINISTRATORUL BAZEI SPORTIVE</p>
          <h1 className="text-[28px] leading-[1.16] text-heading">Rapoarte de activitate</h1>
          <p className="max-w-[710px] text-[13px] leading-normal text-muted">
            O imagine clară asupra rezervărilor, utilizării facilităților și intervențiilor.
          </p>
        </div>
      </div>

      {/* Filtrele: luna (perioada) și facilitatea; se aplică la „Aplică filtrele”. */}
      <div className="flex flex-wrap items-center gap-3">
        <label className={`${secondaryButton} relative cursor-pointer gap-2`}>
          {periodLabel(draft.month)}
          <ChevronDownIcon className="size-3.5" />
          <input
            type="month"
            aria-label="Luna raportului"
            value={draft.month}
            onClick={(event) => {
              try {
                event.currentTarget.showPicker();
              } catch {
                // browsere fără showPicker: câmpul rămâne utilizabil de la tastatură
              }
            }}
            onChange={(event) => {
              if (MONTH.test(event.target.value)) setDraft((d) => ({ ...d, month: event.target.value }));
            }}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <div className="w-56 [&_select]:h-10">
          <Select
            aria-label="Facilitatea"
            value={draft.facilityId ?? ""}
            onChange={(event) => setDraft((d) => ({ ...d, facilityId: event.target.value || null }))}
          >
            <option value="">Toate facilitățile</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </div>
        <button type="button" className={primaryButton} disabled={!changed} onClick={apply}>
          Aplică filtrele
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
          {error}
        </p>
      )}
      {exportError && (
        <p role="alert" className="rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
          {exportError}
        </p>
      )}

      <div className={`flex flex-col gap-4 ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
        {/* Indicatorii perioadei. */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cards.map(([label, value]) => (
            <Card key={label} className="flex flex-col gap-2 px-4 py-3">
              <p className="text-xs text-muted">{label}</p>
              <p className="text-[28px] leading-none text-primary">{typeof value === "number" ? value : "—"}</p>
            </Card>
          ))}
        </div>

        {/* Încasările perioadei: plățile încasate, rambursările și netul. */}
        {report && (
          <Card className="flex flex-col gap-4 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg text-heading">Încasări</h2>
              <p className="text-xs text-muted">
                Plățile după data încasării, rambursările după data rambursării · {periodLabel(month)}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1 rounded-lg bg-bg px-4 py-3">
                <p className="text-xs text-muted">Încasat</p>
                <p className="text-[24px] leading-none text-heading">{lei(report.revenue.collected)}</p>
              </div>
              <div className="flex flex-col gap-1 rounded-lg bg-bg px-4 py-3">
                <p className="text-xs text-muted">Rambursat</p>
                <p className="text-[24px] leading-none text-[#ac443c]">
                  {report.revenue.refunded > 0 ? `− ${lei(report.revenue.refunded)}` : lei(0)}
                </p>
              </div>
              <div className="flex flex-col gap-1 rounded-lg bg-[#e7f2ef] px-4 py-3">
                <p className="text-xs text-primary">Net</p>
                <p className="text-[24px] leading-none font-semibold text-primary">{lei(report.revenue.net)}</p>
              </div>
            </div>
            <p className="text-xs text-muted">
              {report.revenue.reducedPriceBookings} {report.revenue.reducedPriceBookings === 1 ? "plată" : "plăți"} la preț
              redus · {report.revenue.fullPriceBookings} la preț întreg
            </p>
            {/* KAN-114: graficele încasărilor (împărțirea net / rambursat și netul pe facilități). */}
            <RevenueChart revenue={report.revenue} rows={report.byFacility} />
          </Card>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Distribuția pe facilități (barele sunt relative la facilitatea cu cele mai multe rezervări). */}
          <Card className="flex flex-col gap-3 p-5">
            <h2 className="text-lg text-heading">Rezervări pe facilitate</h2>
            <p className="text-xs text-muted">Număr de rezervări · inclusiv anulările</p>
            <div className="flex flex-col gap-3">
              {report?.byFacility.map((row) => (
                <div key={row.facilityId} className="grid grid-cols-[110px_1fr_32px] items-center gap-3 text-[13px]">
                  <span className="truncate text-heading">{row.facilityName}</span>
                  <span className="h-3 overflow-hidden rounded-full bg-bg">
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${(row.total / maxTotal) * 100}%` }} />
                  </span>
                  <span className="text-right font-semibold text-primary">{row.total}</span>
                </div>
              ))}
              {report && report.byFacility.length === 0 && <p className="text-sm text-muted">Nicio facilitate în raport.</p>}
            </div>
          </Card>

          <Card className="flex flex-col gap-3 p-5">
            <h2 className="text-lg text-heading">Exportă raportul</h2>
            <p className="text-xs text-muted">
              Perioadă selectată · {monthName(month)}
              <br />
              {report?.note ?? "Date agregate, fără informații personale."}
            </p>
            <div className="flex flex-col items-start gap-2">
              {FORMATS.map(({ format, label, primary }) => (
                <button
                  key={format}
                  type="button"
                  disabled={exporting !== null || !report}
                  onClick={() => void download(format)}
                  className={`rounded-lg border px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                    primary ? "border-primary bg-primary text-white hover:opacity-90" : "border-[#dde5e2] bg-white text-heading hover:bg-bg"
                  }`}
                >
                  {exporting === format ? "Se exportă…" : label}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted">Include indicatori, distribuția pe facilități și situația închiderilor.</p>
          </Card>
        </div>

        {/* Tabelul pe facilități. */}
        <Card className="overflow-x-auto p-5">
          <table className="w-full min-w-[680px] border-collapse">
            <thead>
              <tr className="bg-bg">
                <th className={th}>Facilitate</th>
                <th className={th}>Viitoare</th>
                <th className={th}>Finalizate</th>
                <th className={th}>Anulate</th>
                <th className={th}>Total</th>
                <th className={th}>Încasări (net)</th>
              </tr>
            </thead>
            <tbody>
              {report?.byFacility.map((row) => (
                <tr key={row.facilityId} className="border-b border-[#dde5e2] last:border-0">
                  <td className={`${td} font-semibold text-heading`}>{row.facilityName}</td>
                  <td className={td}>{row.upcoming}</td>
                  <td className={td}>{row.completed}</td>
                  <td className={td}>{row.cancelled}</td>
                  <td className={`${td} text-primary`}>{row.total}</td>
                  <td className={`${td} whitespace-nowrap`}>{lei(row.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        {/* Închiderile de mentenanță din perioadă. */}
        {report && (
          <section className="flex flex-col gap-1 rounded-xl bg-[#e7f2ef] px-5 py-4 text-primary">
            <p className="text-[13px] font-semibold">Mentenanță</p>
            <p className="text-xs">
              {report.maintenance.closures} {report.maintenance.closures === 1 ? "închidere" : "închideri"} ·{" "}
              {report.maintenance.bookingsCancelled} rezervări anulate · {report.maintenance.quotasRefunded} cote restituite ·{" "}
              {report.maintenance.usersNotified} utilizatori notificați. Datele reflectă starea curentă a evidenței.
            </p>
          </section>
        )}
      </div>

      {/* Gradul de ocupare pentru aceleași filtre aplicate (luna și facilitatea). */}
      <OccupancySection {...monthRange(month)} facilityId={facilityId} periodLabel={periodLabel(month)} onUnauthorized={logout} />

      {/* Raportul lunar trimis automat pe e-mail (nu depinde de filtrele de mai sus). */}
      <MonthlyReportSection onUnauthorized={logout} />
    </>
  );
}
