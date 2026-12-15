// Pagina „Jurnal și notificări” (Figma: „Administrare · Jurnal și notificări · Desktop”).
//
// Urmărește intervențiile, anulările și livrarea alertelor automate, conform Swagger:
//   GET  /admin/audit-log                         → jurnalul zilei (filtre: tip, facilitate), paginat
//   GET  /admin/audit-log/export                  → jurnalul zilei ca fișier CSV
//   GET  /admin/notification-deliveries           → alertele din coada de reîncercare
//   GET  /admin/notification-deliveries/{id}      → „Vezi detaliile livrării”
//   POST /admin/notification-deliveries/{id}/retry → „Reîncearcă acum”
//   GET  /facilities                              → numele facilităților (coloana „Facilitate”)
// Dacă serverul nu oferă încă livrarea notificărilor (404 / 501), cardul ei nu apare;
// jurnalul funcționează independent.
//
// Filtrele stau în adresă (?zi=2026-10-20&tip=...&facilitate=...&pagina=2), ca pagina
// să poată fi reîncărcată sau trimisă unui coleg. Textele vin de la server, dar React
// le afișează ca text simplu (fără HTML).

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import { useAuth } from "../../context/useAuth";
import {
  AUDIT_EVENT_GROUPS,
  AUDIT_EVENT_LABEL,
  AUDIT_EVENT_TYPES,
  auditResultTone,
  CHANNEL_LABEL,
  DELIVERY_STATUS_LABEL,
  PENDING_DELIVERY,
  exportAuditLog,
  getAuditLog,
  getFacilityKinds,
  getNotificationDeliveries,
  getNotificationDelivery,
  retryNotificationDelivery,
  type AuditEventType,
  type AuditPage,
  type DeliveriesPage,
  type FacilityKind,
  type NotificationDelivery,
} from "../api";
import AdminDialog from "../components/AdminDialog";
import { Card, DateInput, Select, primaryButton, secondaryButton } from "../components/ActivityForm";
import Pagination from "../components/Pagination";
import { saveFile } from "../download";
import { bucharestParts, formatClock, formatDayMonthYear, isValidIsoDate, todayInBucharest } from "../time";

/** Câte intrări pe pagină. */
const PAGE_SIZE = 20;
// Forma acceptată pentru id-ul din adresă (UUID sau număr); orice altceva e ignorat.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
// Prima zi acceptată în selectorul de dată (jurnalul nu are nimic mai vechi).
const MIN_DAY = "2026-01-01";

const th = "px-3 py-2.5 text-left text-[10px] font-semibold tracking-wide text-muted uppercase";

/** Mesajul pentru administrator, după eroarea primită de la server. */
function describeError(error: unknown) {
  if (error instanceof ApiError && error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
  if (error instanceof ApiError && (error.status === 404 || error.status === 501)) return "Serverul nu oferă încă jurnalul de acțiuni.";
  return error instanceof Error ? error.message : "Jurnalul nu a putut fi încărcat.";
}

/** Culoarea rezultatului: anulările, eșecurile și rambursările ies în evidență. */
function resultTone(type: AuditEventType | null) {
  return auditResultTone(type, "text-heading");
}

/** „Reminder USV-1021-042 · E-mail” — rândul unei livrări. */
function deliveryTitle(d: NotificationDelivery) {
  return [d.reference ?? "Notificare", d.channel ? CHANNEL_LABEL[d.channel] : null].filter(Boolean).join(" · ");
}

/** „în 1 minut” / „la 16:05” — când va fi următoarea încercare automată. */
function nextAttempt(iso: string, now: number) {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  if (minutes <= 0) return "automat, în curând";
  if (minutes < 60) return `automat, în ${minutes} ${minutes === 1 ? "minut" : "minute"}`;
  return `automat, la ${formatClock(iso)}`;
}

export default function AdminJournalPage() {
  const { logout } = useAuth();
  const [params, setParams] = useSearchParams();

  // Parametrii din adresă sunt date de la utilizator: îi validăm înainte de folosire.
  const rawDay = params.get("zi");
  const day = isValidIsoDate(rawDay) ? rawDay : todayInBucharest();
  const rawType = params.get("tip");
  const type = AUDIT_EVENT_TYPES.find((t) => t === rawType) ?? null;
  const rawFacility = params.get("facilitate");
  const facilityId = rawFacility && ID_PATTERN.test(rawFacility) ? rawFacility : null;
  const rawPage = Number(params.get("pagina") ?? "1");
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 10_000 ? rawPage : 1;

  const [facilities, setFacilities] = useState<FacilityKind[]>([]);
  const [result, setResult] = useState<{ key: string; data: AuditPage | null; error: string | null } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  // Livrările: `null` = încă nu s-au încărcat sau serverul nu le oferă (cardul nu apare).
  const [deliveries, setDeliveries] = useState<DeliveriesPage | null>(null);
  const [deliveriesKey, setDeliveriesKey] = useState(0);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const closeDetails = useCallback(() => setDetailsId(null), []);
  const [now, setNow] = useState(() => Date.now());

  const requestKey = `${day}|${type ?? ""}|${facilityId ?? ""}|${page}|${reloadKey}`;

  /** Schimbă filtrele din adresă; orice filtru nou duce înapoi la prima pagină. */
  const setFilters = (next: { zi?: string; tip?: string | null; facilitate?: string | null; pagina?: string | null }) => {
    const search = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) search.set(key, value);
      else search.delete(key);
    }
    if (next.pagina === undefined) search.delete("pagina");
    setExportError(null);
    setParams(search);
  };

  // Lista facilităților (pentru filtru și coloana „Facilitate / referință”), o singură dată.
  useEffect(() => {
    const controller = new AbortController();
    getFacilityKinds(controller.signal)
      .then(setFacilities)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) logout();
      });
    return () => controller.abort();
  }, [logout]);

  // Jurnalul, la fiecare schimbare de filtru sau pagină.
  useEffect(() => {
    const controller = new AbortController();
    getAuditLog({ date: day, type, facilityId, page, pageSize: PAGE_SIZE }, controller.signal)
      .then((data) => setResult({ key: requestKey, data, error: null }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) logout();
        else setResult({ key: requestKey, data: null, error: describeError(err) });
      });
    return () => controller.abort();
  }, [day, type, facilityId, page, requestKey, logout]);

  // Coada de reîncercare a notificărilor. Dacă serverul nu o oferă, cardul nu apare.
  useEffect(() => {
    const controller = new AbortController();
    getNotificationDeliveries(controller.signal)
      .then((data) => {
        setDeliveries(data);
        setNow(Date.now());
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) logout();
        else setDeliveries(null);
      });
    return () => controller.abort();
  }, [deliveriesKey, logout]);

  /** „Exportă jurnalul”: fișierul CSV al zilei alese vine de la server. */
  const exportList = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const file = await exportAuditLog(day);
      saveFile(file.blob, file.filename ?? `jurnal-${day}.csv`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) logout();
      else setExportError(err instanceof Error ? err.message : "Exportul nu a reușit.");
    } finally {
      setExporting(false);
    }
  };

  /** „Reîncearcă acum”: retrimite alerta; apoi reîncărcăm coada și jurnalul. */
  const retry = async (delivery: NotificationDelivery) => {
    if (retrying) return;
    setRetrying(delivery.id);
    setNotice(null);
    try {
      const updated = await retryNotificationDelivery(delivery.id);
      setNotice({ tone: "ok", text: `${deliveryTitle(updated)}: ${DELIVERY_STATUS_LABEL[updated.status].toLocaleLowerCase("ro-RO")}.` });
      setDeliveriesKey((k) => k + 1);
      setReloadKey((k) => k + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) logout();
      else {
        setNotice({ tone: "error", text: err instanceof Error ? err.message : "Reîncercarea nu a reușit." });
        setDeliveriesKey((k) => k + 1);
      }
    } finally {
      setRetrying(null);
    }
  };

  const current = result && result.key === requestKey ? result : null;
  // Cât se încarcă pagina nouă, păstrăm vizibil rezultatul anterior (estompat).
  const data = (current ?? result)?.data ?? null;
  const loading = !current;
  const error = current?.error ?? null;
  const facilityName = (id: string | null) => (id ? (facilities.find((f) => f.id === id)?.name ?? null) : null);
  const pending = deliveries?.items.filter((d) => PENDING_DELIVERY.includes(d.status)) ?? [];
  const pendingCount = Math.max(deliveries?.pendingRetryCount ?? 0, pending.length);

  return (
    <>
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="text-[11px] font-bold text-primary">ADMINISTRATORUL BAZEI SPORTIVE</p>
        <h1 className="text-[28px] leading-[1.16] text-heading">Jurnal și notificări</h1>
        <p className="max-w-[710px] text-[13px] leading-normal text-muted">
          Urmărește intervențiile, anulările și livrarea alertelor automate.
        </p>
      </div>

      {/* Filtrele: ziua, tipul evenimentului, facilitatea; exportul zilei. */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-52">
          <DateInput id="journal-day" value={day} min={MIN_DAY} onChange={(value) => setFilters({ zi: value })} />
        </div>
        <div className="w-64">
          <Select aria-label="Tipul evenimentului" value={type ?? ""} onChange={(e) => setFilters({ tip: e.target.value || null })}>
            <option value="">Tip: toate evenimentele</option>
            {/* Tipurile pe grupe (rezervări, plăți, orar, facilități și sesizări, notificări, utilizatori). */}
            {AUDIT_EVENT_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.types.map((t) => (
                  <option key={t} value={t}>
                    {AUDIT_EVENT_LABEL[t]}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </div>
        <div className="w-56">
          <Select aria-label="Facilitatea" value={facilityId ?? ""} onChange={(e) => setFilters({ facilitate: e.target.value || null })}>
            <option value="">Facilitate: toate</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </div>
        <button type="button" className={secondaryButton} disabled={exporting} onClick={() => void exportList()}>
          {exporting ? "Se exportă…" : "Exportă jurnalul"}
        </button>
      </div>

      {exportError && (
        <p role="alert" className="rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
          {exportError}
        </p>
      )}

      {/* Jurnalul zilei. */}
      <Card className="flex flex-col gap-4 p-5">
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
            {error}
            <button type="button" className={secondaryButton} onClick={() => setReloadKey((k) => k + 1)}>
              Reîncearcă
            </button>
          </div>
        )}
        <div className={`overflow-x-auto ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
          <table className="w-full min-w-[720px] border-collapse">
            <thead>
              <tr className="bg-bg">
                <th className={th}>Moment</th>
                <th className={th}>Eveniment</th>
                <th className={th}>Facilitate / referință</th>
                <th className={th}>Rezultat</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((e) => {
                const where = [facilityName(e.facilityId), e.reference].filter(Boolean).join(" · ");
                const secondLine = e.description ?? e.actorName;
                return (
                  <tr key={e.id} className="border-b border-[#dde5e2] align-top last:border-0">
                    <td className="px-3 py-3 text-[13px] font-semibold text-heading">
                      {/* Ziua apare doar dacă evenimentul nu e din ziua aleasă (ex. altă zi a unei blocări). */}
                      {bucharestParts(e.occurredAt).date === day ? formatClock(e.occurredAt) : `${formatDayMonthYear(bucharestParts(e.occurredAt).date)} · ${formatClock(e.occurredAt)}`}
                    </td>
                    <td className="px-3 py-3 text-[13px]">
                      <p className="text-heading">{e.title ?? (e.type ? AUDIT_EVENT_LABEL[e.type] : "Acțiune")}</p>
                      {secondLine && <p className="text-muted">{secondLine}</p>}
                    </td>
                    <td className="px-3 py-3 text-[13px] text-heading">{where || "—"}</td>
                    <td className={`px-3 py-3 text-[13px] ${resultTone(e.type)}`}>{e.result ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!loading && data && data.items.length === 0 && (
            <p className="py-8 text-center text-sm text-muted">Niciun eveniment în jurnal pentru filtrele alese.</p>
          )}
          {loading && !data && !error && <p className="py-8 text-center text-sm text-muted">Se încarcă jurnalul…</p>}
        </div>
        {data && (
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            totalItems={data.totalItems}
            shown={data.items.length}
            loading={loading}
            onPage={(n) => setFilters({ pagina: n > 1 ? String(n) : null })}
          />
        )}
      </Card>

      {notice && (
        <p role={notice.tone === "error" ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm ${notice.tone === "error" ? "bg-[#fcedea] text-[#ac443c]" : "bg-[#e7f2ef] text-primary"}`}>
          {notice.text}
        </p>
      )}

      {/* Coada de reîncercare: alertele care nu au ajuns încă la destinatar. */}
      {deliveries && pendingCount > 0 && (
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-lg text-heading">
            {pendingCount} {pendingCount === 1 ? "notificare în așteptarea livrării" : "notificări în așteptarea livrării"}
          </h2>
          {pending.map((d) => (
            <div key={d.id} className="flex flex-col gap-2 border-t border-[#dde5e2] pt-3 first:border-0 first:pt-0">
              <p className="text-[13px] text-muted">
                {deliveryTitle(d)}
                <br />
                {d.nextAttemptAt ? `Următoarea încercare: ${nextAttempt(d.nextAttemptAt, now)}.` : DELIVERY_STATUS_LABEL[d.status]}
                {d.lastError && ` ${d.lastError}`}
              </p>
              <div className="flex flex-wrap gap-3">
                <button type="button" className={primaryButton} disabled={retrying !== null} onClick={() => void retry(d)}>
                  {retrying === d.id ? "Se retrimite…" : "Reîncearcă acum"}
                </button>
                <button type="button" className={secondaryButton} onClick={() => setDetailsId(d.id)}>
                  Vezi detaliile livrării
                </button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {deliveries && (
        <section className="flex flex-col gap-1 rounded-xl bg-[#e7f2ef] px-5 py-4 text-primary">
          <p className="text-[13px] font-semibold">O alertă întârziată nu reactivează o facilitate blocată</p>
          <p className="text-xs">
            Blocarea și anulările rămân aplicate. Retrimiterile sunt înregistrate pentru a evita pierderea notificărilor.
          </p>
        </section>
      )}

      {detailsId && <DeliveryDetailsDialog deliveryId={detailsId} onClose={closeDetails} onUnauthorized={logout} />}
    </>
  );
}

/** Fereastra „Detaliile livrării” (GET /admin/notification-deliveries/{id}). */
function DeliveryDetailsDialog(props: { deliveryId: string; onClose: () => void; onUnauthorized: () => void }) {
  const { deliveryId, onClose, onUnauthorized } = props;
  const [state, setState] = useState<{ delivery: NotificationDelivery | null; error: string | null } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getNotificationDelivery(deliveryId, controller.signal)
      .then((delivery) => setState({ delivery, error: null }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else setState({ delivery: null, error: err instanceof Error ? err.message : "Detaliile nu au putut fi încărcate." });
      });
    return () => controller.abort();
  }, [deliveryId, onUnauthorized]);

  const d = state?.delivery ?? null;
  const when = (iso: string | null) => (iso ? `${formatDayMonthYear(bucharestParts(iso).date)} · ${formatClock(iso)}` : "—");
  const rows: [string, string][] = d
    ? [
        ["Referință", d.reference ?? "—"],
        ["Canal", d.channel ? CHANNEL_LABEL[d.channel] : "—"],
        ["Stare", DELIVERY_STATUS_LABEL[d.status]],
        ["Încercări", String(d.attempts)],
        ["Următoarea încercare", when(d.nextAttemptAt)],
        ["Ultima eroare", d.lastError ?? "—"],
        ["Creată", when(d.createdAt)],
      ]
    : [];

  return (
    <AdminDialog title="Detaliile livrării" width={520} onClose={onClose}>
      {!state && <p className="text-sm text-muted">Se încarcă…</p>}
      {state?.error && (
        <p role="alert" className="text-sm text-[#ac443c]">
          {state.error}
        </p>
      )}
      {d && (
        <dl className="grid grid-cols-[160px_1fr] gap-x-4 gap-y-2 text-[13px]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd className="text-heading">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </AdminDialog>
  );
}
