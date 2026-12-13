// Secțiunea „Gradul de ocupare” din pagina „Rapoarte” (KAN-112).
//
// Folosește aceleași filtre ca raportul de activitate (luna și facilitatea aplicate):
//   GET /admin/reports/occupancy?from=&to=[&facilityId=]
// Unitatea este „ora-loc”: o oră din program pentru un loc (bazinul cu 4 culoare are
// 4 ore-loc pe oră). Ocuparea = ore-loc rezervate / ore-loc disponibile; orele blocate
// de activități USV sau mentenanță nu sunt disponibile.
//
//   - 4 indicatori pentru toate facilitățile din raport;
//   - tabelul pe facilități (ocupare, rezervate / disponibile, blocate); un rând se alege
//     pentru hartă;
//   - harta „zi a săptămânii × oră” a facilității alese (culoare mai închisă = mai ocupat),
//     cu detaliile celulei la trecerea mouse-ului / la focus și legenda;
//   - cele mai aglomerate și cele mai goale intervale.

import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { getOccupancyReport, type OccupancyCell, type OccupancyReport } from "../api";
import { Card } from "./ActivityForm";

const th = "px-3 py-2.5 text-left text-[10px] font-semibold tracking-wide text-muted uppercase";
const td = "px-3 py-3 text-[13px]";

/**
 * Scara de culori a hărții: o singură nuanță (culoarea principală), de la deschis la închis.
 * Pe cele două trepte închise textul e alb, ca să rămână lizibil.
 */
const STEPS: { max: number; background: string; text: string; label: string }[] = [
  { max: 20, background: "#eaf3f2", text: "text-heading", label: "0–20%" },
  { max: 40, background: "#c2dfdb", text: "text-heading", label: "20–40%" },
  { max: 60, background: "#8cc1bc", text: "text-heading", label: "40–60%" },
  { max: 80, background: "#2f7b7d", text: "text-white", label: "60–80%" },
  { max: 100, background: "#145e63", text: "text-white", label: "80–100%" },
];
/** Celulele fără ore disponibile (totul blocat): gri, hașurat. */
const BLOCKED_STYLE = {
  background: "repeating-linear-gradient(45deg, #eef1f0, #eef1f0 4px, #dfe5e3 4px, #dfe5e3 8px)",
};

function step(rate: number) {
  return STEPS.find((s) => rate < s.max) ?? STEPS[STEPS.length - 1];
}

/** 92.5 → „92,5%”; null → „—”. */
function percent(rate: number | null) {
  return rate === null ? "—" : `${rate.toLocaleString("ro-RO", { maximumFractionDigits: 1 })}%`;
}

/** Descrierea completă a unei celule (pentru detalii și cititoarele de ecran). */
function describeCell(cell: OccupancyCell) {
  if (cell.available === 0) return `${cell.label}, ${cell.hour}: blocat în toată perioada (activități USV sau mentenanță).`;
  return `${cell.label}, ${cell.hour}: ${percent(cell.rate)} ocupat · ${cell.booked} din ${cell.available} ore-loc rezervate${
    cell.blocked ? ` · ${cell.blocked} blocate` : ""
  }.`;
}

/** Mesajul pentru administrator, după eroarea primită de la server. */
function describeError(error: unknown) {
  if (error instanceof ApiError && error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
  if (error instanceof ApiError && (error.status === 404 || error.status === 501)) return "Serverul nu oferă încă gradul de ocupare.";
  return error instanceof Error ? error.message : "Gradul de ocupare nu a putut fi încărcat.";
}

/** Bara de ocupare (lățimea = procentul). */
function RateBar({ rate }: { rate: number | null }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-2.5 w-28 overflow-hidden rounded-full bg-bg">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${rate ?? 0}%` }} />
      </span>
      <span className="w-12 text-right font-semibold text-heading">{percent(rate)}</span>
    </span>
  );
}

/** Lista „cele mai aglomerate” / „cele mai goale” intervale. */
function RankedList({ title, cells }: { title: string; cells: OccupancyCell[] }) {
  return (
    <div className="flex flex-1 flex-col gap-2 rounded-xl bg-bg p-4">
      <p className="text-[13px] font-semibold text-heading">{title}</p>
      {cells.length === 0 ? (
        <p className="text-xs text-muted">Nu există intervale disponibile în perioadă.</p>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {cells.map((c) => (
            <li key={`${c.weekday}-${c.hour}`} className="flex items-center justify-between gap-3 text-[13px] text-heading">
              <span>
                {c.label}, {c.hour}
              </span>
              <span className="text-xs text-muted">
                {c.booked} / {c.available} ore-loc · <span className="font-semibold text-heading">{percent(c.rate)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export default function OccupancySection(props: {
  from: string;
  to: string;
  facilityId: string | null;
  /** Textul perioadei, ex. „1–31 octombrie 2026”. */
  periodLabel: string;
  onUnauthorized: () => void;
}) {
  const { from, to, facilityId, periodLabel, onUnauthorized } = props;
  const requestKey = `${from}|${to}|${facilityId ?? ""}`;
  const [result, setResult] = useState<{ key: string; report: OccupancyReport | null; error: string | null } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<OccupancyCell | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getOccupancyReport({ from, to, facilityId }, controller.signal)
      .then((report) => setResult({ key: requestKey, report, error: null }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else setResult({ key: requestKey, report: null, error: describeError(err) });
      });
    return () => controller.abort();
  }, [from, to, facilityId, requestKey, onUnauthorized]);

  const current = result && result.key === requestKey ? result : null;
  const report = (current ?? result)?.report ?? null;
  const loading = !current;
  // Facilitatea din hartă: cea aleasă în tabel, altfel prima din raport.
  const facility = report?.facilities.find((f) => f.facilityId === selected) ?? report?.facilities[0] ?? null;

  // Harta: zilele și orele care apar în date (programul diferă de la o facilitate la alta).
  const weekdays = facility ? [...new Map(facility.heatmap.map((c) => [c.weekday, c.label])).entries()].sort((a, b) => a[0] - b[0]) : [];
  const hours = facility ? [...new Set(facility.heatmap.map((c) => c.hour))].sort() : [];
  const cellAt = (weekday: number, hour: string) => facility?.heatmap.find((c) => c.weekday === weekday && c.hour === hour) ?? null;

  const tiles: [string, string, string][] = report
    ? [
        ["Ocupare generală", percent(report.overall.rate), "ore-loc rezervate din cele disponibile"],
        ["Ore-loc rezervate", String(report.overall.booked), `din ${report.overall.available} disponibile`],
        ["Ore-loc libere", String(report.overall.free), "au rămas nerezervate"],
        ["Ore-loc blocate", String(report.overall.blocked), "activități USV și mentenanță"],
      ]
    : [];

  return (
    <Card className="flex flex-col gap-5 p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg text-heading">Gradul de ocupare</h2>
        <p className="max-w-[760px] text-xs leading-normal text-muted">
          {periodLabel} · o „oră-loc” este o oră din program pentru un loc (bazinul cu 4 culoare are 4 pe oră). Ocuparea
          = ore-loc rezervate / ore-loc disponibile; orele blocate de activități USV sau mentenanță nu se numără ca
          disponibile.
        </p>
      </div>

      {current?.error && (
        <p role="alert" className="rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
          {current.error}
        </p>
      )}
      {!report && !current?.error && <p className="py-6 text-center text-sm text-muted">Se calculează gradul de ocupare…</p>}

      {report && (
        <div className={`flex flex-col gap-5 ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {tiles.map(([label, value, note]) => (
              <div key={label} className="flex flex-col gap-1.5 rounded-xl border border-[#dde5e2] px-4 py-3">
                <p className="text-xs text-muted">{label}</p>
                <p className="text-[28px] leading-none text-primary">{value}</p>
                <p className="text-[11px] text-muted">{note}</p>
              </div>
            ))}
          </div>

          {/* Pe facilități; rândul ales dă harta de dedesubt. */}
          {report.facilities.length > 1 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse">
                <thead>
                  <tr className="bg-bg">
                    <th className={th}>Facilitate</th>
                    <th className={th}>Ocupare</th>
                    <th className={th}>Rezervate / disponibile</th>
                    <th className={th}>Blocate</th>
                    <th className={th}>Hartă</th>
                  </tr>
                </thead>
                <tbody>
                  {report.facilities.map((f) => {
                    const active = f.facilityId === facility?.facilityId;
                    return (
                      <tr key={f.facilityId} className={`border-b border-[#dde5e2] last:border-0 ${active ? "bg-[#f3f8f7]" : ""}`}>
                        <td className={`${td} font-semibold text-heading`}>
                          {f.name}
                          <span className="block text-xs font-normal text-muted">
                            {f.openingTime}–{f.closingTime} · {f.capacity === 1 ? "1 loc" : `${f.capacity} locuri`}
                          </span>
                        </td>
                        <td className={td}>
                          <RateBar rate={f.totals.rate} />
                        </td>
                        <td className={`${td} text-heading`}>
                          {f.totals.booked} / {f.totals.available}
                        </td>
                        <td className={`${td} text-heading`}>{f.totals.blocked}</td>
                        <td className={td}>
                          <button
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSelected(f.facilityId);
                              setHovered(null);
                            }}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                              active ? "border-primary bg-primary text-white" : "border-[#dde5e2] bg-white text-heading hover:bg-bg"
                            }`}
                          >
                            {active ? "Afișată" : "Vezi harta"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {facility && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="text-[15px] font-semibold text-heading">{facility.name} · zi a săptămânii × oră</h3>
                <p className="text-xs text-muted">
                  Ocupare {percent(facility.totals.rate)} · {facility.totals.booked} din {facility.totals.available} ore-loc
                  rezervate
                </p>
              </div>

              {facility.heatmap.length === 0 ? (
                <p className="text-sm text-muted">Facilitatea nu are ore în program în această perioadă.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="border-separate border-spacing-[3px]" onMouseLeave={() => setHovered(null)}>
                    <caption className="sr-only">
                      Gradul de ocupare pentru {facility.name}, pe zile ale săptămânii și ore. Fiecare celulă are procentul ocupat.
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col" className="w-20" />
                        {hours.map((h) => (
                          <th key={h} scope="col" className="px-0.5 text-[10px] font-semibold text-muted">
                            {h.slice(0, 2)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {weekdays.map(([weekday, label]) => (
                        <tr key={weekday}>
                          <th scope="row" className="pr-2 text-left text-xs font-semibold whitespace-nowrap text-heading">
                            {label}
                          </th>
                          {hours.map((h) => {
                            const cell = cellAt(weekday, h);
                            if (!cell) return <td key={h} className="h-9 w-11 rounded-[4px] bg-[#f5f6f2]" aria-label="În afara programului" />;
                            const blocked = cell.available === 0 || cell.rate === null;
                            const s = blocked ? null : step(cell.rate!);
                            const isHovered = hovered?.weekday === cell.weekday && hovered.hour === cell.hour;
                            return (
                              <td
                                key={h}
                                tabIndex={0}
                                title={describeCell(cell)}
                                aria-label={describeCell(cell)}
                                onMouseEnter={() => setHovered(cell)}
                                onFocus={() => setHovered(cell)}
                                style={blocked ? BLOCKED_STYLE : { background: s!.background }}
                                className={`h-9 w-11 cursor-default rounded-[4px] text-center text-[11px] font-semibold outline-none ${
                                  blocked ? "text-muted" : s!.text
                                } ${isHovered ? "ring-2 ring-heading ring-offset-1" : ""} focus-visible:ring-2 focus-visible:ring-heading`}
                              >
                                {blocked ? "—" : Math.round(cell.rate!)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Detaliile celulei de sub mouse (sau cu focus); altfel, o indicație. */}
              <p className="min-h-5 text-xs text-heading" aria-live="polite">
                {hovered ? describeCell(hovered) : "Treci cu mouse-ul peste o celulă (sau folosește Tab) pentru detalii."}
              </p>

              {/* Legenda scării de culori. */}
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
                <span className="font-semibold text-heading">Ocupare</span>
                {STEPS.map((s) => (
                  <span key={s.label} className="flex items-center gap-1.5">
                    <span className="inline-block size-3.5 rounded-[3px]" style={{ background: s.background }} />
                    {s.label}
                  </span>
                ))}
                <span className="flex items-center gap-1.5">
                  <span className="inline-block size-3.5 rounded-[3px]" style={BLOCKED_STYLE} />
                  blocat (USV / mentenanță)
                </span>
              </div>

              <div className="flex flex-col gap-3 md:flex-row">
                <RankedList title="Cele mai aglomerate intervale" cells={facility.busiest} />
                <RankedList title="Cele mai goale intervale" cells={facility.quietest} />
              </div>
            </div>
          )}

          {report.facilities.length === 0 && <p className="text-sm text-muted">Nicio facilitate în raport.</p>}
        </div>
      )}
    </Card>
  );
}
