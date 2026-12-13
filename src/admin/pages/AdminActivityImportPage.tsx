// Pagina „Importă orarul din CSV” (/admin/orar/import) — KAN-106.
//
//   1. Administratorul alege fișierul CSV (cel mult 512 KB, 500 de rânduri). „Descarcă modelul”
//      oferă un fișier cu antetul corect și două rânduri de exemplu, cu facilitățile existente.
//   2. Fișierul este verificat la server (POST /admin/activities/import/preview), fără nicio
//      modificare: fiecare rând primește starea „Corect”, „Rezervări suprapuse” sau „Eroare”.
//   3. „Importă” (POST /admin/activities/import) creează toate activitățile odată (totul sau nimic).
//      Dacă unele rânduri se suprapun cu rezervări, importul cere confirmarea explicită a anulării
//      lor (`resolveConflicts=true`): titularii sunt anunțați, iar plățile rambursate.
// Rândurile cu erori trebuie corectate în fișier; atunci importul nu este permis.

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../../api/client";
import { useAuth } from "../../context/useAuth";
import {
  IMPORT_COLUMNS,
  IMPORT_MAX_ROWS,
  getFacilityKinds,
  importActivities,
  previewActivityImport,
  type FacilityKind,
  type ImportPreview,
  type ImportResult,
  type ImportRow,
  type ImportRowStatus,
} from "../api";
import { Card, primaryButton, secondaryButton } from "../components/ActivityForm";
import { buildCsv, saveFile } from "../download";
import { bucharestParts, formatShortDate, formatTimeRange, shiftDate, todayInBucharest } from "../time";

const th = "px-3 py-2.5 text-[10px] font-semibold tracking-wide text-muted uppercase";

/** Eticheta și culorile fiecărei stări de rând. */
const ROW_STATUS: Record<ImportRowStatus, { label: string; className: string }> = {
  ok: { label: "Corect", className: "bg-[#e7f2ef] text-primary" },
  conflict: { label: "Rezervări suprapuse", className: "bg-[#fdf3e2] text-[#9a6412]" },
  error: { label: "Eroare", className: "bg-[#fcedea] text-[#ac443c]" },
};

/** Mesajul pentru administrator, după eroarea primită de la server. */
function describeError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
    if (error.status === 413) return "Fișierul este prea mare (cel mult 512 KB).";
    if (error.status === 404 || error.status === 501) return "Serverul nu oferă încă importul orarului.";
    return error.message;
  }
  return error instanceof Error ? error.message : "Fișierul nu a putut fi verificat.";
}

/** 1536 → „1,5 KB”. */
function fileSize(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toLocaleString("ro-RO", { maximumFractionDigits: 1 })} KB`;
}

/** 12.5 → „12,50 lei”. */
const lei = (amount: number) => `${amount.toLocaleString("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} lei`;

/** „3 rânduri”, „1 rând”. */
const rowsLabel = (n: number) => (n === 1 ? "1 rând" : `${n} rânduri`);

/**
 * Modelul CSV: antetul și două rânduri de exemplu, cu facilitățile existente și date
 * din săptămânile următoare (ca exemplul să treacă verificarea dacă e importat ca atare).
 */
function downloadTemplate(facilities: FacilityKind[]) {
  const first = facilities[0]?.name ?? "Sală de sport";
  const second = facilities[1]?.name ?? first;
  // Luni, peste două săptămâni.
  const today = todayInBucharest();
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const monday = shiftDate(today, ((8 - weekday) % 7 || 7) + 7);
  const rows = [
    ["Curs de specialitate", "curs", first, "Facultatea de Educație Fizică și Sport", monday, "10:00", "12:00", "saptamanal", shiftDate(monday, 28), "Facilitate rezervată pentru curs."],
    ["Competiție sportivă USV", "eveniment", second, "Liga studenților", shiftDate(monday, 5), "14:00", "18:00", "", "", ""],
  ];
  saveFile(buildCsv([...IMPORT_COLUMNS], rows), "model-orar.csv");
}

/** Prima apariție a rândului: „22 feb. 2027 · 10:00–12:00”. */
function firstOccurrence(row: ImportRow) {
  if (!row.startTime || !row.endTime) return "—";
  return `${formatShortDate(bucharestParts(row.startTime).date)} · ${formatTimeRange(row.startTime, row.endTime)}`;
}

export default function AdminActivityImportPage() {
  const { logout } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [facilities, setFacilities] = useState<FacilityKind[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // „Reîncearcă” are rost doar dacă problema nu e chiar fișierul (ex. rețea, eroare de server).
  const [retryable, setRetryable] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  // Facilitățile, pentru modelul CSV (numele trebuie să fie exact cele din aplicație).
  useEffect(() => {
    const controller = new AbortController();
    getFacilityKinds(controller.signal)
      .then(setFacilities)
      .catch((err: unknown) => {
        if (!controller.signal.aborted && err instanceof ApiError && err.status === 401) logout();
      });
    return () => controller.abort();
  }, [logout]);

  /** 401 → deconectare; altfel mesajul de eroare. */
  const handleError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      logout();
      return;
    }
    setError(describeError(err));
    setRetryable(!(err instanceof ApiError) || err.status >= 500);
  };

  /** Verifică fișierul ales la server (nu modifică nimic). */
  const check = async (chosen: File) => {
    setChecking(true);
    setError(null);
    setPreview(null);
    setConfirmed(false);
    try {
      setPreview(await previewActivityImport(chosen));
    } catch (err) {
      handleError(err);
    } finally {
      setChecking(false);
    }
  };

  /** Un fișier nou: îl ținem minte și îl verificăm imediat. */
  const choose = (chosen: File | undefined) => {
    if (!chosen) return;
    setFile(chosen);
    setResult(null);
    setOnlyProblems(false);
    void check(chosen);
  };

  /** „Importă”: creează activitățile; dacă între timp s-a schimbat ceva, reverifică fișierul. */
  const runImport = async () => {
    if (!file || !preview || importing) return;
    setImporting(true);
    setError(null);
    try {
      setResult(await importActivities(file, preview.affectedBookings > 0 && confirmed));
      setPreview(null);
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === "ACTIVITY_CONFLICTS_WITH_BOOKINGS" || err.code === "IMPORT_HAS_ERRORS")
      ) {
        // Au apărut rezervări sau activități noi: arătăm verificarea nouă, nu importăm pe ascuns.
        await check(file);
        setError(`${describeError(err)} Verificarea a fost refăcută; revizuiește rândurile înainte de import.`);
      } else {
        handleError(err);
      }
    } finally {
      setImporting(false);
    }
  };

  /** Pornește de la capăt, cu alt fișier. */
  const reset = () => {
    setFile(null);
    setPreview(null);
    setResult(null);
    setError(null);
    setConfirmed(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const busy = checking || importing;
  const needsConfirmation = (preview?.affectedBookings ?? 0) > 0;
  const canImport = Boolean(preview?.canImport) && (!needsConfirmation || confirmed) && !busy;
  const shownRows = preview ? preview.rows.filter((r) => !onlyProblems || r.status !== "ok") : [];
  const importCount = preview ? preview.okRows + preview.conflictRows : 0;

  return (
    <>
      <div className="flex flex-col items-start gap-4 md:flex-row md:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="text-[11px] font-bold text-primary">ADMINISTRATORUL BAZEI SPORTIVE</p>
          <h1 className="text-[28px] leading-[1.16] text-heading">Importă orarul din CSV</h1>
          <p className="max-w-[710px] text-[13px] leading-normal text-muted">
            Adaugă dintr-odată cursurile și evenimentele unui semestru. Fiecare rând este verificat ca la adăugarea
            manuală, iar importul se face doar dacă toate rândurile sunt corecte.
          </p>
        </div>
        <Link to="/admin/orar" className={secondaryButton}>
          ← Înapoi la orar
        </Link>
      </div>

      {result ? (
        <Card className="flex flex-col gap-4 p-5">
          <div role="status" className="flex flex-col gap-1 rounded-xl bg-[#e7f2ef] px-5 py-4 text-primary">
            <p className="text-lg font-semibold">
              {result.created === 1 ? "A fost creată 1 activitate." : `Au fost create ${result.created} activități.`}
            </p>
            <p className="text-sm">
              {result.cancelledBookings > 0
                ? `${result.cancelledBookings} rezervări suprapuse au fost anulate; titularii au fost anunțați, iar plățile rambursate.`
                : "Nicio rezervare nu a fost afectată."}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/admin/orar" className={primaryButton}>
              Vezi orarul
            </Link>
            <button type="button" className={secondaryButton} onClick={reset}>
              Importă alt fișier
            </button>
          </div>
        </Card>
      ) : (
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold text-heading">1 · Alege fișierul</h2>
            <p className="text-[13px] leading-normal text-muted">
              Antetul: <span className="font-mono text-xs text-heading">{IMPORT_COLUMNS.join(";")}</span>. Ultimele trei
              coloane sunt opționale. „tip” este „curs” sau „eveniment”, „facilitate” este numele din aplicație, data se
              scrie AAAA-LL-ZZ sau ZZ.LL.AAAA, orele HH:00, „repetare” este goală sau „saptamanal” (cu „pana_la”).
              Separator „;” sau „,”; cel mult 512 KB și {IMPORT_MAX_ROWS} de rânduri.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {/* Câmpul de fișier e ascuns; butonul lui are textul și stilul din administrare. */}
            <input
              ref={inputRef}
              id="import-file"
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              disabled={busy}
              onChange={(e) => choose(e.target.files?.[0])}
            />
            <label
              htmlFor="import-file"
              className={`${primaryButton} cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}
            >
              {file ? "Alege alt fișier" : "Alege fișierul .csv"}
            </label>
            {/* Modelul folosește numele facilităților, deci așteptăm lista lor. */}
            <button
              type="button"
              className={secondaryButton}
              disabled={facilities.length === 0}
              onClick={() => downloadTemplate(facilities)}
            >
              Descarcă modelul CSV
            </button>
            {file && (
              <p className="text-[13px] text-heading">
                {file.name} <span className="text-muted">· {fileSize(file.size)}</span>
              </p>
            )}
          </div>
          {checking && <p className="text-sm text-muted">Se verifică fișierul…</p>}
        </Card>
      )}

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
          {error}
          {retryable && file && !preview && !busy && !result && (
            <button type="button" className={secondaryButton} onClick={() => void check(file)}>
              Reîncearcă
            </button>
          )}
        </div>
      )}

      {preview && !result && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {(
              [
                ["Rânduri în fișier", preview.totalRows],
                ["Corecte", preview.okRows],
                ["Cu rezervări suprapuse", preview.conflictRows],
                ["Cu erori", preview.errorRows],
              ] as const
            ).map(([label, value]) => (
              <Card key={label} className="flex flex-col gap-2 px-4 py-3">
                <p className="text-xs text-muted">{label}</p>
                <p className={`text-[28px] leading-none ${label === "Cu erori" && value > 0 ? "text-[#ac443c]" : "text-primary"}`}>
                  {value}
                </p>
              </Card>
            ))}
          </div>

          <Card className="flex flex-col gap-4 p-5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="flex-1 text-base font-semibold text-heading">2 · Verifică rândurile</h2>
              <label className="flex items-center gap-2 text-[13px] text-heading">
                <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
                Doar rândurile cu probleme
              </label>
            </div>

            {/* Textele vin de la server (inclusiv din fișier), dar React le afișează ca text simplu. */}
            <div className="overflow-x-auto">
              {shownRows.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted">Toate rândurile sunt corecte.</p>
              ) : (
                <table className="w-full min-w-[900px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="bg-[#eef3f1]">
                      <th scope="col" className={th}>Rând</th>
                      <th scope="col" className={th}>Activitate</th>
                      <th scope="col" className={th}>Facilitate</th>
                      <th scope="col" className={th}>Prima apariție</th>
                      <th scope="col" className={th}>Apariții</th>
                      <th scope="col" className={th}>Stare</th>
                      <th scope="col" className={th}>Detalii</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownRows.map((r) => (
                      <tr key={r.row} className="border-b border-[#eef3f1] align-top last:border-0">
                        <td className="px-3 py-3 text-muted">{r.row}</td>
                        <td className="px-3 py-3 font-semibold text-heading">{r.name ?? "—"}</td>
                        <td className="px-3 py-3 text-heading">{r.facilityName ?? "—"}</td>
                        <td className="px-3 py-3 whitespace-nowrap text-heading">{firstOccurrence(r)}</td>
                        <td className="px-3 py-3 text-heading">{r.occurrences || "—"}</td>
                        <td className="px-3 py-3">
                          <span className={`inline-block rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${ROW_STATUS[r.status].className}`}>
                            {ROW_STATUS[r.status].label}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-xs">
                          {r.errors.length > 0 ? (
                            <ul className="flex list-disc flex-col gap-1 pl-4 text-[#ac443c]">
                              {r.errors.map((message) => (
                                <li key={message}>{message}</li>
                              ))}
                            </ul>
                          ) : r.affectedBookings > 0 ? (
                            <span className="text-[#9a6412]">
                              {r.affectedBookings === 1 ? "1 rezervare va fi anulată" : `${r.affectedBookings} rezervări vor fi anulate`}
                            </span>
                          ) : (
                            <span className="text-muted">Interval liber</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </Card>

          <Card className="flex flex-col gap-4 p-5">
            <h2 className="text-base font-semibold text-heading">3 · Importă</h2>
            {!preview.canImport ? (
              <p className="rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
                {rowsLabel(preview.errorRows)} cu erori. Corectează fișierul și alege-l din nou; importul se face doar
                când toate rândurile sunt corecte.
              </p>
            ) : needsConfirmation ? (
              <div className="flex flex-col gap-3 rounded-lg bg-[#fdf3e2] px-4 py-3 text-sm text-[#7a4f0e]">
                <p>
                  Orarul se suprapune cu <strong>{preview.affectedBookings}</strong>{" "}
                  {preview.affectedBookings === 1 ? "rezervare" : "rezervări"}. La import vor fi anulate, iar titularii
                  vor fi anunțați.
                  {preview.paymentsToRefund > 0 &&
                    ` Se vor rambursa ${preview.paymentsToRefund} ${preview.paymentsToRefund === 1 ? "plată" : "plăți"}, în total ${lei(preview.refundTotal)}.`}
                </p>
                <label className="flex items-start gap-2 font-semibold">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={confirmed}
                    disabled={busy}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  Am verificat rândurile și confirm anularea rezervărilor suprapuse.
                </label>
              </div>
            ) : (
              <p className="text-sm text-muted">Toate rândurile sunt corecte și nicio rezervare nu este afectată.</p>
            )}
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" className={secondaryButton} disabled={busy} onClick={reset}>
                Renunță
              </button>
              <button type="button" className={primaryButton} disabled={!canImport} onClick={() => void runImport()}>
                {importing ? "Se importă…" : `Importă ${importCount === 1 ? "1 activitate" : `${importCount} activități`}`}
              </button>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
