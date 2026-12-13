// Texte comune pentru sesizările utilizatorilor (pagina „Sesizări” și fereastra unei sesizări).

import type { ReportStatus } from "./api";

/** Starea sesizării și culoarea etichetei (fundal + text). */
export const REPORT_STATUS: Record<ReportStatus, { label: string; tone: string }> = {
  new: { label: "Nouă", tone: "bg-[#fdf3e3] text-[#926018]" },
  in_progress: { label: "În lucru", tone: "bg-[#eef3f1] text-heading" },
  resolved: { label: "Rezolvată", tone: "bg-[#e7f2ef] text-primary" },
};
