// Pagina „Facilități” (/admin/facilitati): administrarea facilităților bazei sportive (KAN-82).
//
//   - 3 carduri: total, active, dezactivate;
//   - tabel: facilitate (nume, campus), sporturi, program, capacitate, prețuri, stare, acțiuni;
//   - „Adaugă facilitate” și „Editează” deschid formularul (POST / PUT /admin/facilities);
//   - „Dezactivează” cere confirmare (DELETE /admin/facilities/{id}): facilitatea rămâne în istoric,
//     dar nu mai poate fi rezervată. Serverul refuză dacă mai are rezervări active (409).
// Lista vine din catalog: GET /facilities?includeUnavailable=true (și cele dezactivate, `closed`).

import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { useAuth } from "../../context/useAuth";
import { PlusIcon } from "../AdminIcons";
import {
  AMENITY_OPTIONS,
  SPORT_OPTIONS,
  deactivateFacility,
  getAdminFacilities,
  type AdminFacility,
  type FacilityStatus,
} from "../api";
import AdminDialog from "../components/AdminDialog";
import { Card, primaryButton, secondaryButton } from "../components/ActivityForm";
import FacilityFormDialog from "../components/FacilityFormDialog";
import { describeFacilityError } from "../facilityForm";

const th = "px-3 py-2.5 text-[10px] font-semibold tracking-wide text-muted uppercase";

/** Starea facilității în tabel (`closed` = dezactivată din această pagină). */
const STATUS: Record<FacilityStatus, { label: string; className: string }> = {
  operational: { label: "Activă", className: "bg-[#e7f2ef] text-primary" },
  under_maintenance: { label: "În mentenanță", className: "bg-[#fdf3e2] text-[#9a6412]" },
  university_activity: { label: "Activitate USV", className: "bg-[#eef3f1] text-heading" },
  closed: { label: "Dezactivată", className: "bg-[#fcedea] text-[#ac443c]" },
};

const sportLabel = (code: string) => SPORT_OPTIONS.find((o) => o.code === code)?.label ?? code;
const amenityLabel = (code: string) => AMENITY_OPTIONS.find((o) => o.code === code)?.label ?? code;

/** 12.5 → „12,50 lei”; null → „—”. */
function lei(value: number | null) {
  if (value === null) return "—";
  return `${value.toLocaleString("ro-RO", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })} lei`;
}

/** Mesajul pentru administrator, după eroarea primită la încărcarea listei. */
function describeLoadError(error: unknown) {
  if (error instanceof ApiError && error.status === 403) return "Contul tău nu mai are drepturi de administrator.";
  return error instanceof Error ? error.message : "Facilitățile nu au putut fi încărcate.";
}

/** Ce fereastră e deschisă: formularul (nouă / editare) sau confirmarea dezactivării. */
type OpenDialog = { kind: "form"; facility: AdminFacility | null } | { kind: "deactivate"; facility: AdminFacility } | null;

export default function AdminFacilitiesPage() {
  const { logout } = useAuth();
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ key: number; data: AdminFacility[] | null; error: string | null } | null>(null);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);

  // Lista facilităților; se reîncarcă după fiecare salvare sau dezactivare.
  useEffect(() => {
    const controller = new AbortController();
    getAdminFacilities(controller.signal)
      .then((data) => setResult({ key: reload, data, error: null }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) logout();
        else setResult({ key: reload, data: null, error: describeLoadError(err) });
      });
    return () => controller.abort();
  }, [reload, logout]);

  const loading = !result || result.key !== reload;
  // Cât se reîncarcă, păstrăm vizibilă lista anterioară (estompată).
  const facilities = result?.data ?? null;
  const active = facilities?.filter((f) => f.status !== "closed").length;
  const inactive = facilities?.filter((f) => f.status === "closed").length;

  /** „Dezactivează” confirmat: cererea la server, apoi lista nouă. */
  const confirmDeactivate = async (facility: AdminFacility) => {
    if (deactivating) return;
    setDeactivating(true);
    setDeactivateError(null);
    try {
      await deactivateFacility(facility.id);
      setDialog(null);
      setNotice(`Facilitatea „${facility.name}” a fost dezactivată. Rămâne în istoric, dar nu mai poate fi rezervată.`);
      setReload((n) => n + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) logout();
      else setDeactivateError(describeFacilityError(err).message);
    } finally {
      setDeactivating(false);
    }
  };

  const cards: [string, number | undefined][] = [
    ["Total facilități", facilities?.length],
    ["Active", active],
    ["Dezactivate", inactive],
  ];

  return (
    <>
      <div className="flex flex-col items-start gap-4 md:flex-row md:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="text-[11px] font-bold text-primary">ADMINISTRATORUL BAZEI SPORTIVE</p>
          <h1 className="text-[28px] leading-[1.16] text-heading">Facilități</h1>
          <p className="max-w-[710px] text-[13px] leading-normal text-muted">
            Adaugă facilități noi, actualizează programul, capacitatea, prețurile și dotările sau dezactivează o facilitate
            care nu mai este folosită.
          </p>
        </div>
        <button
          type="button"
          className={`${primaryButton} gap-2`}
          disabled={!facilities}
          onClick={() => {
            setNotice(null);
            setDialog({ kind: "form", facility: null });
          }}
        >
          <PlusIcon className="size-4" />
          Adaugă facilitate
        </button>
      </div>

      {notice && (
        <p role="status" className="rounded-lg bg-[#e7f2ef] px-4 py-3 text-sm text-primary">
          {notice}
        </p>
      )}

      <div className="grid grid-cols-3 gap-3">
        {cards.map(([title, value]) => (
          <Card key={title} className="flex flex-col gap-2 px-4 py-3">
            <p className="text-xs text-muted">{title}</p>
            <p className="text-[28px] leading-none text-primary">{typeof value === "number" ? value : "—"}</p>
          </Card>
        ))}
      </div>

      <Card className="flex flex-col gap-4 p-5">
        {result?.error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
            {result.error}
            <button type="button" className={secondaryButton} onClick={() => setReload((n) => n + 1)}>
              Reîncearcă
            </button>
          </div>
        )}

        {/* Textele vin de la server, dar React le afișează ca text simplu (fără HTML). */}
        <div className={`overflow-x-auto ${loading && facilities ? "opacity-50" : ""}`} aria-busy={loading}>
          {!facilities && !result?.error && <p className="py-10 text-center text-sm text-muted">Se încarcă facilitățile…</p>}
          {facilities && facilities.length === 0 && (
            <p className="py-10 text-center text-sm text-muted">Nu există facilități. Adaugă prima facilitate.</p>
          )}
          {facilities && facilities.length > 0 && (
            <table className="w-full min-w-[960px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-[#eef3f1]">
                  <th scope="col" className={th}>Facilitate</th>
                  <th scope="col" className={th}>Sporturi și dotări</th>
                  <th scope="col" className={th}>Program</th>
                  <th scope="col" className={th}>Capacitate</th>
                  <th scope="col" className={th}>Preț întreg / redus</th>
                  <th scope="col" className={th}>Stare</th>
                  <th scope="col" className={th}>Acțiuni</th>
                </tr>
              </thead>
              <tbody>
                {facilities.map((f) => {
                  const status = STATUS[f.status];
                  return (
                    <tr key={f.id} className="border-b border-[#eef3f1] align-top last:border-0">
                      <td className="px-3 py-3">
                        <p className="font-semibold text-heading">{f.name}</p>
                        <p className="text-xs text-muted">{f.campus || "—"}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-heading">{f.sports.map(sportLabel).join(", ") || "—"}</p>
                        {f.amenities.length > 0 && <p className="text-xs text-muted">{f.amenities.map(amenityLabel).join(" · ")}</p>}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-heading">
                        {f.openingTime}–{f.closingTime}
                      </td>
                      <td className="px-3 py-3 text-heading">
                        {f.capacity === null ? "—" : f.capacity === 1 ? "1 rezervare / oră" : `${f.capacity} rezervări / oră`}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-heading">
                        {lei(f.fullPrice)} / {lei(f.reducedPrice)}
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-block rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${status.className}`}>
                          {status.label}
                        </span>
                        {f.statusNote && <p className="mt-1 text-xs text-muted">{f.statusNote}</p>}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col items-start gap-1.5">
                          <button
                            type="button"
                            className="text-xs font-semibold whitespace-nowrap text-primary hover:underline"
                            onClick={() => {
                              setNotice(null);
                              setDialog({ kind: "form", facility: f });
                            }}
                          >
                            Editează
                          </button>
                          {f.status !== "closed" && (
                            <button
                              type="button"
                              className="text-xs font-semibold whitespace-nowrap text-[#ac443c] hover:underline"
                              onClick={() => {
                                setNotice(null);
                                setDeactivateError(null);
                                setDialog({ kind: "deactivate", facility: f });
                              }}
                            >
                              Dezactivează
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {dialog?.kind === "form" && facilities && (
        <FacilityFormDialog
          facility={dialog.facility}
          facilities={facilities}
          onClose={() => setDialog(null)}
          onUnauthorized={logout}
          onSaved={(saved, created) => {
            setDialog(null);
            setNotice(created ? `Facilitatea „${saved.name}” a fost adăugată.` : `Modificările pentru „${saved.name}” au fost salvate.`);
            setReload((n) => n + 1);
          }}
        />
      )}

      {dialog?.kind === "deactivate" && (
        <AdminDialog
          title="Dezactivează facilitatea"
          subtitle={<p className="text-xs text-muted">{dialog.facility.name}</p>}
          width={520}
          locked={deactivating}
          onClose={() => setDialog(null)}
        >
          <p className="text-sm text-heading">
            Facilitatea nu va mai putea fi rezervată și va apărea închisă în catalog. Rezervările și jurnalul rămân în
            istoric, iar cererile deschise din lista de așteptare se închid.
          </p>
          <p className="text-sm text-muted">
            Dacă mai are rezervări active care nu s-au încheiat, anulează-le întâi (din „Rezervări” sau cu o blocare pentru
            mentenanță), ca utilizatorii să fie anunțați.
          </p>
          {deactivateError && (
            <p role="alert" className="rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
              {deactivateError}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-3 border-t border-[#dde5e2] pt-4">
            <button type="button" className={secondaryButton} disabled={deactivating} onClick={() => setDialog(null)}>
              Renunță
            </button>
            <button
              type="button"
              className="flex h-10 items-center rounded-lg bg-[#ac443c] px-5 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
              disabled={deactivating}
              onClick={() => void confirmDeactivate(dialog.facility)}
            >
              {deactivating ? "Se dezactivează…" : "Dezactivează"}
            </button>
          </div>
        </AdminDialog>
      )}
    </>
  );
}
