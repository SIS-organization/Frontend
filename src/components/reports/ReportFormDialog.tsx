import { useEffect, useRef, useState } from "react";
import Modal from "../common/Modal";
import { getFacilities, type Facility } from "../../api/facilities";
import {
  createReport,
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  photoProblem,
  reportErrorText,
  uploadReportPhoto,
  type FacilityReport,
} from "../../api/reports";
import { useBookings } from "../../context/useBookings";
import { dayMonthYearLabel } from "../../utils/bookingDisplay";
import { hourLabel } from "../../utils/dates";

// Fereastra „Sesizare nouă”: facilitatea, rezervarea (opțional), descrierea și o fotografie
// opțională. Sesizarea se trimite întâi (POST /facility-reports), apoi fotografia
// (PUT /facility-reports/{id}/photo). Dacă doar fotografia eșuează, sesizarea rămâne
// trimisă, iar fotografia se poate adăuga din listă cât timp sesizarea e „nouă”.

type Props = {
  open: boolean;
  /** Facilitatea aleasă deja (ex. din pagina facilității). */
  initialFacilityId?: string | null;
  onClose: () => void;
  /** Sesizarea a fost trimisă; `photoError` = fotografia nu a putut fi adăugată. */
  onSent: (report: FacilityReport, photoError: string | null) => void;
};

export default function ReportFormDialog({ open, initialFacilityId, onClose, onSent }: Props) {
  const { bookings } = useBookings();
  const [facilities, setFacilities] = useState<Facility[] | null>(null);
  const [facilityId, setFacilityId] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState("");
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Lista facilităților, la prima deschidere.
  useEffect(() => {
    if (!open || facilities) return;
    getFacilities({ includeUnavailable: true, pageSize: 100 })
      .then((result) => setFacilities(result.items))
      .catch(() => setFacilities([]));
  }, [open, facilities]);

  // Adresa temporară a previzualizării se eliberează când se schimbă fotografia.
  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url);
  }, [photo]);

  // Facilitatea aleasă: cea din formular sau, până la prima alegere, cea primită.
  const chosenFacility = facilityId ?? initialFacilityId ?? "";
  // Rezervările mele la facilitatea aleasă (cele mai noi primele), pentru câmpul opțional.
  const myBookings = bookings
    .filter((b) => b.facilityId === chosenFacility && b.status !== "cancelled")
    .sort((a, b) => `${b.date}${b.hour}`.localeCompare(`${a.date}${a.hour}`));
  const length = description.trim().length;
  const valid = chosenFacility !== "" && length >= DESCRIPTION_MIN && length <= DESCRIPTION_MAX;

  const reset = () => {
    setFacilityId(null);
    setBookingId("");
    setDescription("");
    setPhoto(null);
    setError(null);
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const pickPhoto = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    const problem = photoProblem(file);
    if (problem) {
      setError(problem);
      if (fileInput.current) fileInput.current.value = "";
      return;
    }
    setPhoto({ file, url: URL.createObjectURL(file) });
  };

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    let report: FacilityReport;
    try {
      report = await createReport({ facilityId: chosenFacility, bookingId: bookingId || null, description });
    } catch (err) {
      setError(reportErrorText(err));
      setBusy(false);
      return;
    }
    // Sesizarea e trimisă; fotografia, separat (o eroare aici nu o anulează).
    let photoError: string | null = null;
    if (photo) {
      try {
        report = await uploadReportPhoto(report.id, photo.file);
      } catch (err) {
        photoError = reportErrorText(err);
      }
    }
    setBusy(false);
    reset();
    onSent(report, photoError);
  };

  return (
    <Modal open={open} onClose={close} title="Sesizare nouă" size="lg">
      <p className="text-[13px] text-muted">
        Ai observat ceva stricat sau periculos? Descrie problema; administratorul bazei sportive o vede imediat și îți
        răspunde aici.
      </p>

      <label htmlFor="report-facility" className="mt-4 block text-[13px] font-semibold text-heading">
        Facilitatea
      </label>
      <select
        id="report-facility"
        value={chosenFacility}
        disabled={busy}
        onChange={(event) => {
          setFacilityId(event.target.value);
          setBookingId("");
        }}
        className="mt-1.5 h-11 w-full rounded-lg border border-black/15 bg-white px-3 text-sm outline-none focus:border-primary"
      >
        <option value="">{facilities ? "Alege facilitatea" : "Se încarcă…"}</option>
        {facilities?.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>

      {myBookings.length > 0 && (
        <>
          <label htmlFor="report-booking" className="mt-4 block text-[13px] font-semibold text-heading">
            Rezervarea <span className="font-normal text-muted">(opțional)</span>
          </label>
          <select
            id="report-booking"
            value={bookingId}
            disabled={busy}
            onChange={(event) => setBookingId(event.target.value)}
            className="mt-1.5 h-11 w-full rounded-lg border border-black/15 bg-white px-3 text-sm outline-none focus:border-primary"
          >
            <option value="">Fără rezervare</option>
            {myBookings.map((b) => (
              <option key={b.id} value={b.id}>
                {dayMonthYearLabel(b.date)}, {hourLabel(b.hour)} · {b.code}
              </option>
            ))}
          </select>
        </>
      )}

      <label htmlFor="report-description" className="mt-4 block text-[13px] font-semibold text-heading">
        Ce s-a întâmplat?
      </label>
      <textarea
        id="report-description"
        rows={5}
        maxLength={DESCRIPTION_MAX}
        value={description}
        disabled={busy}
        onChange={(event) => setDescription(event.target.value)}
        placeholder="Ex.: Plasa porții din stânga este ruptă."
        className="mt-1.5 w-full rounded-lg border border-black/15 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
      />
      <p className={`mt-1 text-right text-[11px] ${length > 0 && length < DESCRIPTION_MIN ? "text-red-700" : "text-muted"}`}>
        {length < DESCRIPTION_MIN ? `Cel puțin ${DESCRIPTION_MIN} caractere · ` : ""}
        {description.length}/{DESCRIPTION_MAX}
      </p>

      <p className="mt-2 text-[13px] font-semibold text-heading">
        Fotografie <span className="font-normal text-muted">(opțional · JPEG, PNG sau WebP, cel mult 2 MB)</span>
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-3">
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          onChange={(event) => pickPhoto(event.target.files?.[0])}
          className="text-sm file:mr-3 file:h-9 file:rounded-lg file:border file:border-black/10 file:bg-white file:px-3 file:text-[13px] file:font-semibold"
        />
        {photo && (
          <>
            <img src={photo.url} alt="Previzualizarea fotografiei" className="h-20 w-28 rounded-lg object-cover" />
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPhoto(null);
                if (fileInput.current) fileInput.current.value = "";
              }}
              className="text-[12px] font-semibold text-red-700 hover:underline"
            >
              Scoate fotografia
            </button>
          </>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={close}
          className="h-10 rounded-lg border border-black/10 bg-white px-4 text-[13px] font-semibold text-heading hover:bg-bg disabled:opacity-50"
        >
          Renunță
        </button>
        <button
          type="button"
          disabled={!valid || busy}
          onClick={() => void submit()}
          className="h-10 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
        >
          {busy ? "Se trimite…" : "Trimite sesizarea"}
        </button>
      </div>
    </Modal>
  );
}
