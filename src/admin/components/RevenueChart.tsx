// Graficele din blocul „Încasări” al paginii „Rapoarte” (KAN-114). Folosesc datele raportului
// deja încărcat (GET /admin/reports/summary), pentru perioada și facilitatea alese:
//
//   1. „Din ce s-a încasat”: o bară împărțită în ce a rămas (net) și ce s-a rambursat,
//      cu legenda și procentele;
//   2. „Încasări nete pe facilitate”: câte o bară orizontală pe facilitate, cea mai mare
//      prima. Un net negativ (rambursări mai mari decât încasările din perioadă) pleacă
//      spre stânga, în roșu, de la o linie de zero.
//
// Valorile sunt scrise lângă bare (puține facilități), iar la trecerea mouse-ului sau la
// focus apare și ponderea din total. Textele folosesc culorile de text, nu culoarea barei.

import { useState } from "react";
import type { ReportFacilityRow, ReportRevenue } from "../api";
import { lei } from "../bookingText";

// Nuanța teal a aplicației, puțin mai saturată, ca barele să se distingă clar de roșu
// (verificată pentru daltonism, contrast și saturație cu validatorul de palete).
const NET = "#00897b"; // net, încasări pozitive
const REFUND = "#ac443c"; // rambursări / net negativ

/** „31%”, rotunjit; sub 1% apare „<1%”, ca o valoare mică să nu pară zero. */
function percent(part: number, whole: number) {
  if (whole <= 0 || part <= 0) return "0%";
  const value = (part / whole) * 100;
  return value < 1 ? "<1%" : `${Math.round(value)}%`;
}

/** Bara „Încasat = net + rambursat”. */
function CompositionBar({ revenue }: { revenue: ReportRevenue }) {
  const { collected, refunded } = revenue;
  if (collected <= 0) {
    return <p className="text-sm text-muted">Nicio plată încasată în perioada aleasă.</p>;
  }
  // Rambursările pot privi plăți din altă perioadă; bara le limitează la suma încasată.
  const refundedShown = Math.min(refunded, collected);
  const kept = collected - refundedShown;
  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex h-4 gap-[2px] overflow-hidden rounded-full bg-bg"
        role="img"
        aria-label={`Din ${lei(collected)} încasați: ${lei(kept)} rămași (${percent(kept, collected)}), ${lei(refundedShown)} rambursați (${percent(refundedShown, collected)}).`}
      >
        {kept > 0 && (
          <span className="h-full rounded-l-full" style={{ width: `${(kept / collected) * 100}%`, background: NET }} />
        )}
        {refundedShown > 0 && (
          <span
            className={`h-full ${kept > 0 ? "" : "rounded-l-full"} rounded-r-full`}
            style={{ width: `${(refundedShown / collected) * 100}%`, background: REFUND }}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-sm" style={{ background: NET }} />
          Rămas (net) · <span className="font-semibold text-heading">{lei(kept)}</span> · {percent(kept, collected)}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-sm" style={{ background: REFUND }} />
          Rambursat · <span className="font-semibold text-heading">{lei(refundedShown)}</span> ·{" "}
          {percent(refundedShown, collected)}
        </span>
      </div>
    </div>
  );
}

/** Barele orizontale „încasări nete pe facilitate”. */
function FacilityBars({ rows }: { rows: ReportFacilityRow[] }) {
  const [active, setActive] = useState<string | null>(null);
  const sorted = [...rows].sort((a, b) => b.revenue - a.revenue);
  const largest = Math.max(...sorted.map((r) => Math.abs(r.revenue)), 0);
  const hasNegative = sorted.some((r) => r.revenue < 0);
  const totalPositive = sorted.reduce((sum, r) => sum + Math.max(0, r.revenue), 0);

  if (sorted.length === 0) return <p className="text-sm text-muted">Nicio facilitate în raport.</p>;
  if (largest === 0) return <p className="text-sm text-muted">Nicio încasare pe facilități în perioada aleasă.</p>;

  return (
    <ul className="flex flex-col gap-2.5" aria-label="Încasări nete pe facilitate">
      {sorted.map((row) => {
        const width = (Math.abs(row.revenue) / largest) * 100;
        const negative = row.revenue < 0;
        const isActive = active === row.facilityId;
        const label = negative ? `− ${lei(Math.abs(row.revenue))}` : lei(row.revenue);
        const share = negative ? "rambursări mai mari decât încasările" : `${percent(row.revenue, totalPositive)} din net`;
        const shareShort = negative ? "negativ" : percent(row.revenue, totalPositive);
        return (
          <li
            key={row.facilityId}
            tabIndex={0}
            onMouseEnter={() => setActive(row.facilityId)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(row.facilityId)}
            onBlur={() => setActive(null)}
            aria-label={`${row.facilityName}: ${label}, ${share}`}
            className={`grid grid-cols-[110px_1fr_140px] items-center gap-3 rounded-md px-1 py-0.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
              isActive ? "bg-bg" : ""
            }`}
          >
            <span className="truncate text-heading" title={row.facilityName}>
              {row.facilityName}
            </span>
            {/* Cu valori negative, zero e la mijloc: pozitivele spre dreapta, negativele spre stânga. */}
            <span className={`relative h-3 ${hasNegative ? "grid grid-cols-2" : "block"}`}>
              {hasNegative ? (
                <>
                  <span className="flex justify-end border-r border-black/20">
                    {negative && (
                      <span className="h-3 rounded-l-[4px]" style={{ width: `${width}%`, background: REFUND }} />
                    )}
                  </span>
                  <span className="flex">
                    {!negative && row.revenue > 0 && (
                      <span className="h-3 rounded-r-[4px]" style={{ width: `${width}%`, background: NET }} />
                    )}
                  </span>
                </>
              ) : (
                <span className="block h-3 rounded-r-[4px]" style={{ width: `${width}%`, background: NET }} />
              )}
            </span>
            <span className="whitespace-nowrap text-right">
              {/* La trecerea mouse-ului / la focus, ponderea apare pe același rând, înaintea valorii. */}
              {isActive && <span className="mr-1.5 text-[11px] text-muted">{shareShort}</span>}
              <span className="font-semibold text-heading">{label}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Cele două grafice, unul sub altul, în blocul „Încasări”. */
export default function RevenueChart({ revenue, rows }: { revenue: ReportRevenue; rows: ReportFacilityRow[] }) {
  return (
    <div className="grid grid-cols-1 gap-6 border-t border-[#eef3f1] pt-4 lg:grid-cols-2">
      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-heading">Din ce s-a încasat</h3>
        <CompositionBar revenue={revenue} />
      </section>
      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-heading">Încasări nete pe facilitate</h3>
        <FacilityBars rows={rows} />
      </section>
    </div>
  );
}
