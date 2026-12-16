import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import Button from "../components/common/Button";
import Modal from "../components/common/Modal";
import TimeGrid, { TimeGridLegend } from "../components/booking/TimeGrid";
import BookingCheckout from "../components/booking/BookingCheckout";
import WaitlistJoinPanel from "../components/booking/WaitlistJoinPanel";
import FacilityReviews from "../components/rating/FacilityReviews";
import NextFreeSlots from "../components/booking/NextFreeSlots";
import { useBookings } from "../context/useBookings";
import { getFacility, getFacilityAvailability, type DayAvailability, type Facility, type SlotCell } from "../api/facilities";
import { formatDate, toISO, weekDays } from "../utils/dates";
import { facilityImageUrl } from "../utils/facilityImages";

type SelectedSlot = { facilityId: string; date: string; slot: SlotCell } | null;

function timeLabel(value: string, timezone: string) {
  return new Intl.DateTimeFormat("ro-RO", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

export default function FacilityDetailPage() {
  const { id } = useParams();
  const { addBooking, waitlist } = useBookings();
  const [facilityLoad, setFacilityLoad] = useState<{
    id: string;
    facility: Facility | null;
    error: string | null;
  } | null>(null);
  const [availabilityLoad, setAvailabilityLoad] = useState<{
    key: string;
    days: DayAvailability[];
    error: string | null;
  } | null>(null);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<SelectedSlot>(null);
  const [availabilityVersion, setAvailabilityVersion] = useState(0);
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingDone, setBookingDone] = useState(false);
  const [bookingSlot, setBookingSlot] = useState<SelectedSlot>(null);

  const week = weekDays(offset);
  const from = toISO(week[0]);
  const to = toISO(week[6]);
  const availabilityKey = JSON.stringify([id, from, to, availabilityVersion]);
  const matchingFacilityLoad = facilityLoad?.id === id ? facilityLoad : null;
  const loadingFacility = Boolean(id) && facilityLoad?.id !== id;
  const facility = matchingFacilityLoad?.facility ?? null;
  const facilityError = !id
    ? "Identificatorul facilității lipsește."
    : matchingFacilityLoad?.error ?? null;
  const loadingAvailability = Boolean(id) && availabilityLoad?.key !== availabilityKey;
  const days = availabilityLoad?.key === availabilityKey ? availabilityLoad.days : [];
  const availabilityError = availabilityLoad?.key === availabilityKey ? availabilityLoad.error : null;
  const currentSelection = selected?.facilityId === id ? selected : null;

  useEffect(() => {
    if (!id) return;

    let active = true;

    getFacility(id)
      .then((result) => {
        if (active) setFacilityLoad({ id, facility: result, error: null });
      })
      .catch((requestError: unknown) => {
        if (active) {
          setFacilityLoad({
            id,
            facility: null,
            error: requestError instanceof Error ? requestError.message : "Facilitatea nu a putut fi încărcată.",
          });
        }
      })

    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    if (!id) return;

    let active = true;

    getFacilityAvailability(id, from, to)
      .then((availability) => {
        if (active) setAvailabilityLoad({ key: availabilityKey, days: availability.days, error: null });
      })
      .catch((requestError: unknown) => {
        if (active) {
          setAvailabilityLoad({
            key: availabilityKey,
            days: [],
            error: requestError instanceof Error ? requestError.message : "Disponibilitatea nu a putut fi încărcată.",
          });
        }
      })

    return () => {
      active = false;
    };
  }, [id, from, to, availabilityKey]);

  if (loadingFacility) return <p className="text-muted">Se încarcă facilitatea…</p>;

  if (facilityError || !facility) {
    return (
      <div>
        <p role="alert" className="mb-3 text-red-700">
          Facilitatea nu a putut fi afișată{facilityError ? `: ${facilityError}` : "."}
        </p>
        <Link to="/" className="text-primary underline">Înapoi la facilități</Link>
      </div>
    );
  }

  const timezone = facility.timezone ?? "Europe/Bucharest";
  const imageUrl = facilityImageUrl(facility);
  // Intervalele pe care sunt deja pe lista de așteptare apar în calendar ca „Pe listă”.
  const myWaitlistLabel = (slot: SlotCell) => {
    const entry = waitlist.find(
      (item) => item.facility.id === facility.id && Date.parse(item.startTime) === Date.parse(slot.startTime),
    );
    if (!entry) return null;
    return entry.status === "offered" ? "Ofertă pentru tine" : `Pe listă · #${entry.position ?? "–"}`;
  };
  const isSwimmingPool = facility.amenities.some(
    (amenity) => amenity.code === "swim_lanes",
  ) || facility.sports.some((sport) => sport.code === "swimming");
  const closeBookingModal = () => {
    if (bookingBusy) return;
    setBookingModalOpen(false);
    setBookingSlot(null);
    if (bookingDone) setSelected(null);
    setBookingDone(false);
  };
  const refreshAvailability = () => {
    setSelected(null);
    setAvailabilityVersion((version) => version + 1);
  };
  const changeWeek = (nextOffset: number) => {
    setOffset(nextOffset);
    setSelected(null);
  };
  return (
    <>
      <Link to="/" className="text-sm font-medium text-primary underline">Înapoi la facilități</Link>
      {imageUrl && (
        <img
          src={imageUrl}
          alt={facility.name}
          className="mb-5 mt-3 h-56 w-full rounded-xl object-cover md:h-80"
        />
      )}
      <header className="mb-6 mt-3">
        <p className="text-sm font-medium text-primary">{facility.sports.map((sport) => sport.label).join(" · ")}</p>
        <h1 className="mt-1 text-2xl font-bold">{facility.name}</h1>
        <p className="mt-2 text-muted">
          {isSwimmingPool
            ? "Rezervarea include o singură bandă de înot; banda fizică se alege la sosire."
            : facility.description ?? facility.campus ?? "Alege un interval de 60 de minute din programul facilității."}
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm text-muted">
          {facility.slotDurationMinutes && <span>Durată: {facility.slotDurationMinutes} minute</span>}
          {facility.openingTime && facility.closingTime && (
            <span>Program: {facility.openingTime}–{facility.closingTime}</span>
          )}
          {facility.amenities.map((amenity) => (
            <span key={amenity.code} className="rounded-full bg-white px-3 py-1">{amenity.label}</span>
          ))}
        </div>
        {facility.status !== "operational" && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            {facility.statusNote ?? "Facilitatea poate avea intervale indisponibile."}
          </p>
        )}
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-6">
          <section className="rounded-xl border border-gray-200 bg-white p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">
                {formatDate(from)} – {formatDate(to)}
              </p>
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={() => changeWeek(0)}>Astăzi</Button>
                <Button
                  variant="outline"
                  onClick={() => changeWeek(offset - 1)}
                  aria-label="Săptămâna anterioară"
                >
                  ←
                </Button>
                <Button
                  variant="outline"
                  onClick={() => changeWeek(offset + 1)}
                  aria-label="Săptămâna următoare"
                >
                  →
                </Button>
              </div>
            </div>

            {availabilityError && (
              <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                Disponibilitatea nu a putut fi încărcată: {availabilityError}
              </p>
            )}
            {loadingAvailability ? (
              <p className="py-6 text-center text-sm text-muted">Se încarcă disponibilitatea…</p>
            ) : !availabilityError && days.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">Nu există intervale publicate pentru această săptămână.</p>
            ) : (
              <TimeGrid
                days={days}
                timezone={timezone}
                selectedStartTime={currentSelection?.slot.startTime ?? null}
                onSelect={(date, slot) => setSelected({ facilityId: facility.id, date, slot })}
                cellLabel={myWaitlistLabel}
              />
            )}

            <TimeGridLegend isSwimmingPool={isSwimmingPool} />
            <p className="mt-3 text-xs text-muted">
              Selecția nu rezervă intervalul. Disponibilitatea se reverifică la confirmarea rezervării. Pe un interval
              ocupat te poți înscrie pe lista de așteptare.
            </p>
            {isSwimmingPool && (
              <p className="mt-2 text-xs text-muted">
                Fiecare rezervare ocupă o singură bandă; banda fizică se alege la sosire. Calendarul arată benzile
                rămase libere pentru fiecare interval.
              </p>
            )}
          </section>

          {/* Evaluările altor utilizatori (media și comentariile), sub calendar. */}
          <FacilityReviews facilityId={facility.id} />
        </div>

        <aside className="flex flex-col gap-4">
          {currentSelection?.slot.status === "booked" ? (
            // Interval ocupat de altcineva: înscrierea pe lista de așteptare.
            <WaitlistJoinPanel
              key={currentSelection.slot.startTime}
              facility={{ id: facility.id, name: facility.name }}
              date={currentSelection.date}
              slot={currentSelection.slot}
              timezone={timezone}
              onSlotChanged={refreshAvailability}
            />
          ) : (
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-2 font-semibold">Intervalul selectat</h2>
              {currentSelection ? (
                <>
                  <p className="text-sm">{isSwimmingPool ? "O bandă de înot" : facility.name}</p>
                  <p className="mt-1 text-sm text-muted">
                    {formatDate(currentSelection.date)}, {timeLabel(currentSelection.slot.startTime, timezone)}–
                    {timeLabel(currentSelection.slot.endTime, timezone)}
                  </p>
                  {isSwimmingPool && currentSelection.slot.capacity !== undefined && (
                    <p className="mt-2 text-xs text-muted">
                      {currentSelection.slot.freeSpots ?? 0} din {currentSelection.slot.capacity} benzi libere.
                    </p>
                  )}
                  {currentSelection.slot.label && <p className="mt-2 text-sm text-muted">{currentSelection.slot.label}</p>}
                  <Button
                    className="mt-4 w-full"
                    onClick={() => {
                      setBookingDone(false);
                      setBookingSlot(currentSelection);
                      setBookingModalOpen(true);
                    }}
                  >
                    {isSwimmingPool ? "Rezervă o bandă" : "Rezervă acest interval"}
                  </Button>
                </>
              ) : (
                <p className="text-sm text-muted">Alege un interval liber din calendar pentru a-l rezerva sau unul ocupat pentru lista de așteptare.</p>
              )}
            </div>
          )}
          <NextFreeSlots
            facilityId={facility.id}
            timezone={timezone}
            version={availabilityVersion}
            onPick={(slot) => {
              // Rezervarea directă a intervalului ales: aceeași fereastră ca din calendar.
              const date = new Intl.DateTimeFormat("en-CA", {
                timeZone: timezone,
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
              }).format(new Date(slot.startTime));
              setBookingDone(false);
              setBookingSlot({
                facilityId: facility.id,
                date,
                slot: { startTime: slot.startTime, endTime: slot.endTime, status: "free", bookable: true },
              });
              setBookingModalOpen(true);
            }}
          />
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="mb-2 font-semibold">Ai observat o problemă?</h2>
            <p className="text-sm text-muted">Ceva stricat sau periculos la {facility.name}? Spune-i administratorului.</p>
            <Link
              to={`/sesizari?facilitate=${encodeURIComponent(facility.id)}`}
              className="mt-3 inline-block text-sm font-semibold text-primary hover:underline"
            >
              Trimite o sesizare →
            </Link>
          </div>
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="mb-2 font-semibold">Disponibilitate actualizată</h2>
            <p className="text-sm text-muted">
              {isSwimmingPool
                ? `Fiecare rezervare ocupă o singură bandă; pot exista cel mult ${facility.capacity ?? 4} rezervări simultane. `
                : ""}
              Intervalele de curs, evenimentele USV, mentenanța și orele închise nu pot fi selectate. O alegere din
              calendar nu blochează intervalul și poate deveni indisponibilă până la confirmare.
            </p>
          </div>
        </aside>
      </div>

      <Modal
        open={bookingModalOpen && bookingSlot !== null}
        onClose={closeBookingModal}
        title={
          bookingDone
            ? "Rezervare confirmată"
            : isSwimmingPool
              ? "Confirmă rezervarea unei benzi"
              : "Confirmă rezervarea"
        }
      >
        {bookingSlot && (
          <BookingCheckout
            key={bookingSlot.slot.startTime}
            facility={{ id: facility.id, name: facility.name }}
            slot={{ date: bookingSlot.date, startTime: bookingSlot.slot.startTime, endTime: bookingSlot.slot.endTime }}
            timezone={timezone}
            onBusyChange={setBookingBusy}
            onBooked={(booking) => {
              addBooking(booking); // apare imediat în „Programările mele”
              refreshAvailability();
            }}
            onSlotUnavailable={refreshAvailability}
            onPaid={addBooking}
            onDone={() => setBookingDone(true)}
            onClose={closeBookingModal}
          />
        )}
      </Modal>
    </>
  );
}
