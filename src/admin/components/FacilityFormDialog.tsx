// Fereastra „Adaugă facilitate” / „Editează facilitatea” din pagina „Facilități”.
//
//   - nume, campus, descriere, adresa imaginii;
//   - sporturile (cel puțin unul) și dotările, ca butoane bifabile;
//   - programul (ore fixe), capacitatea (rezervări simultane) și prețurile unui interval de 60 de minute;
//   - „Salvează” trimite POST /admin/facilities (nouă) sau PUT /admin/facilities/{id} (editare).
// Erorile serverului (nume folosit, program sau capacitate în conflict cu rezervările) apar
// lângă câmpul vizat; cât timp se salvează, fereastra nu se poate închide.

import { useState } from "react";
import { ApiError } from "../../api/client";
import {
  AMENITY_OPTIONS,
  FACILITY_LIMITS,
  SPORT_OPTIONS,
  createFacility,
  updateFacility,
  type AdminFacility,
  type AmenityCode,
  type SportCode,
} from "../api";
import {
  CLOSING_HOURS,
  OPENING_HOURS,
  clock,
  describeFacilityError,
  emptyFacilityForm,
  formFromFacility,
  validateFacility,
  type FacilityForm,
  type FacilityFormErrors,
} from "../facilityForm";
import AdminDialog from "./AdminDialog";
import { Field, Select, input, label, primaryButton, secondaryButton } from "./ActivityForm";

/** Un grup de butoane bifabile (sporturi sau dotări). */
function ToggleGroup<T extends string>(props: {
  title: string;
  options: readonly { code: T; label: string }[];
  selected: T[];
  error?: string;
  disabled: boolean;
  onChange: (next: T[]) => void;
}) {
  const { title, options, selected, error, disabled, onChange } = props;
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className={`${label} mb-1.5`}>{title}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const active = selected.includes(option.code);
          return (
            <button
              key={option.code}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              // Ordinea rămâne cea a bifării: primul sport ales dă tipul facilității în backend.
              onClick={() => onChange(active ? selected.filter((c) => c !== option.code) : [...selected, option.code])}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                active ? "border-primary bg-primary text-white" : "border-[#dde5e2] bg-white text-heading hover:bg-bg"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      {error && <p className="text-xs text-[#ac443c]">{error}</p>}
    </fieldset>
  );
}

export default function FacilityFormDialog(props: {
  /** Facilitatea editată; `null` = facilitate nouă. */
  facility: AdminFacility | null;
  /** Toate facilitățile, pentru verificarea numelui repetat. */
  facilities: AdminFacility[];
  onClose: () => void;
  /** După salvare: facilitatea primită de la server. */
  onSaved: (facility: AdminFacility, created: boolean) => void;
  /** 401: sesiunea a expirat. */
  onUnauthorized: () => void;
}) {
  const { facility, facilities, onClose, onSaved, onUnauthorized } = props;
  const [form, setForm] = useState<FacilityForm>(() => (facility ? formFromFacility(facility) : emptyFacilityForm()));
  const [errors, setErrors] = useState<FacilityFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /** Schimbă un câmp și șterge eroarea lui (va fi reverificat la salvare). */
  const set = <K extends keyof FacilityForm>(key: K, value: FacilityForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  /** „Salvează”: validare locală, apoi cererea la server. */
  const save = async () => {
    if (saving) return;
    const others = facilities.filter((f) => f.id !== facility?.id);
    const { body, errors: found } = validateFacility(form, others);
    setErrors(found);
    setServerError(null);
    if (!body) return;
    setSaving(true);
    try {
      const saved = facility ? await updateFacility(facility.id, body) : await createFacility(body);
      onSaved(saved, facility === null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized();
        return;
      }
      const { field, message } = describeFacilityError(error);
      if (field) setErrors((current) => ({ ...current, [field]: message }));
      else setServerError(message);
    } finally {
      setSaving(false);
    }
  };

  const inactive = facility?.status === "closed";

  return (
    <AdminDialog
      title={facility ? "Editează facilitatea" : "Adaugă facilitate"}
      subtitle={
        <p className="text-xs text-muted">
          {facility
            ? inactive
              ? "Facilitatea este dezactivată: modificările se păstrează, dar nu poate fi rezervată."
              : "Modificările se văd imediat în catalog și la rezervare."
            : "Facilitatea nouă apare în catalog și poate fi rezervată imediat."}
        </p>
      }
      width={760}
      locked={saving}
      onClose={onClose}
    >
      <form
        className="flex flex-col gap-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="flex flex-wrap gap-4">
          <Field title="Nume" htmlFor="facility-name" error={errors.name}>
            <input
              id="facility-name"
              className={input}
              value={form.name}
              maxLength={FACILITY_LIMITS.nameMax}
              disabled={saving}
              placeholder="ex. Teren de tenis"
              onChange={(e) => set("name", e.target.value)}
            />
          </Field>
          <Field title="Campus" htmlFor="facility-campus" error={errors.campus}>
            <input
              id="facility-campus"
              className={input}
              value={form.campus}
              maxLength={FACILITY_LIMITS.campusMax}
              disabled={saving}
              placeholder="Campus USV"
              onChange={(e) => set("campus", e.target.value)}
            />
          </Field>
        </div>

        <Field title={`Descriere (opțional, cel mult ${FACILITY_LIMITS.descriptionMax} de caractere)`} htmlFor="facility-description" error={errors.description}>
          <textarea
            id="facility-description"
            className={`${input} h-20 resize-y py-2`}
            value={form.description}
            maxLength={FACILITY_LIMITS.descriptionMax}
            disabled={saving}
            onChange={(e) => set("description", e.target.value)}
          />
        </Field>

        <Field title="Adresa imaginii (opțional, https://…)" htmlFor="facility-image" error={errors.imageUrl}>
          <input
            id="facility-image"
            type="url"
            className={input}
            value={form.imageUrl}
            maxLength={FACILITY_LIMITS.imageUrlMax}
            disabled={saving}
            placeholder="https://usv.ro/imagini/teren.jpg"
            onChange={(e) => set("imageUrl", e.target.value)}
          />
        </Field>

        <ToggleGroup<SportCode>
          title="Sporturi (primul ales este sportul principal)"
          options={SPORT_OPTIONS}
          selected={form.sports}
          error={errors.sports}
          disabled={saving}
          onChange={(next) => set("sports", next)}
        />
        <ToggleGroup<AmenityCode>
          title="Dotări"
          options={AMENITY_OPTIONS}
          selected={form.amenities}
          disabled={saving}
          onChange={(next) => set("amenities", next)}
        />

        <div className="flex flex-wrap gap-4">
          <Field title="Deschidere" htmlFor="facility-opening" error={errors.openingHour}>
            <Select
              id="facility-opening"
              value={form.openingHour}
              disabled={saving}
              onChange={(e) => {
                set("openingHour", Number(e.target.value));
                setErrors((current) => ({ ...current, closingHour: undefined }));
              }}
            >
              {OPENING_HOURS.map((h) => (
                <option key={h} value={h}>
                  {clock(h)}
                </option>
              ))}
            </Select>
          </Field>
          <Field title="Închidere" htmlFor="facility-closing" error={errors.closingHour}>
            <Select
              id="facility-closing"
              value={form.closingHour}
              disabled={saving}
              onChange={(e) => set("closingHour", Number(e.target.value))}
            >
              {CLOSING_HOURS.map((h) => (
                <option key={h} value={h}>
                  {clock(h)}
                </option>
              ))}
            </Select>
          </Field>
          <Field title="Capacitate (rezervări simultane)" htmlFor="facility-capacity" error={errors.capacity}>
            <input
              id="facility-capacity"
              type="number"
              inputMode="numeric"
              min={1}
              max={FACILITY_LIMITS.capacityMax}
              step={1}
              className={input}
              value={form.capacity}
              disabled={saving}
              onChange={(e) => set("capacity", e.target.value)}
            />
          </Field>
        </div>

        <div className="flex flex-wrap gap-4">
          <Field title="Preț întreg / interval (lei)" htmlFor="facility-full-price" error={errors.fullPrice}>
            <input
              id="facility-full-price"
              inputMode="decimal"
              className={input}
              value={form.fullPrice}
              maxLength={8}
              disabled={saving}
              placeholder="ex. 40"
              onChange={(e) => set("fullPrice", e.target.value)}
            />
          </Field>
          <Field title="Preț redus / interval (lei)" htmlFor="facility-reduced-price" error={errors.reducedPrice}>
            <input
              id="facility-reduced-price"
              inputMode="decimal"
              className={input}
              value={form.reducedPrice}
              maxLength={8}
              disabled={saving}
              placeholder="ex. 15"
              onChange={(e) => {
                set("reducedPrice", e.target.value);
              }}
            />
          </Field>
        </div>
        <p className="-mt-3 text-xs text-muted">
          Prețul redus se aplică primelor 4 rezervări din lună ale studenților și cadrelor didactice; 0 înseamnă gratuit.
        </p>

        {serverError && (
          <p role="alert" className="rounded-lg bg-[#fcedea] px-4 py-3 text-sm text-[#ac443c]">
            {serverError}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-3 border-t border-[#dde5e2] pt-4">
          <button type="button" className={secondaryButton} disabled={saving} onClick={onClose}>
            Renunță
          </button>
          <button type="submit" className={primaryButton} disabled={saving}>
            {saving ? "Se salvează…" : facility ? "Salvează modificările" : "Adaugă facilitatea"}
          </button>
        </div>
      </form>
    </AdminDialog>
  );
}
