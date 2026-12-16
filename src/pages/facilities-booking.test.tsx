import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { createBooking } from "../api/bookings";
import type { BookingResponse } from "../api/bookings";
import {
  getFacilities,
  getFacility,
  getFacilityAvailability,
} from "../api/facilities";
import { getPriceQuote } from "../api/payments";
import type {
  Facility,
  FacilityAvailability,
  FacilityListResponse,
} from "../api/facilities";
import type { PriceQuote } from "../api/payments";
import FacilitiesPage from "./FacilitiesPage";
import FacilityDetailPage from "./FacilityDetailPage";

vi.mock("../api/facilities", () => ({
  getFacilities: vi.fn(),
  getFacility: vi.fn(),
  getFacilityAvailability: vi.fn(),
}));

vi.mock("../api/bookings", () => ({
  createBooking: vi.fn(),
}));

vi.mock("../api/payments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/payments")>();
  return { ...actual, getPriceQuote: vi.fn() };
});

vi.mock("../components/booking/NextFreeSlots", () => ({ default: () => null }));
vi.mock("../components/rating/FacilityReviews", () => ({ default: () => null }));

vi.mock("../context/useBookings", () => ({
  useBookings: () => ({ addBooking: vi.fn(), bookings: [], waitlist: [] }),
}));

const facility: Facility = {
  id: "football-field",
  name: "Teren de fotbal",
  description: "Teren exterior",
  sports: [{ code: "football", label: "Fotbal" }],
  amenities: [{ code: "changing_rooms", label: "Vestiare" }],
  status: "operational",
  timezone: "Europe/Bucharest",
};

const facilitiesResponse: FacilityListResponse = {
  page: 1,
  pageSize: 100,
  totalItems: 1,
  totalPages: 1,
  items: [facility],
};

const freeSlot = {
  startTime: "2030-01-07T08:00:00+02:00",
  endTime: "2030-01-07T09:00:00+02:00",
  status: "free" as const,
};

const availability: FacilityAvailability = {
  facilityId: facility.id,
  timezone: "Europe/Bucharest",
  from: "2030-01-07",
  to: "2030-01-13",
  generatedAt: "2030-01-06T12:00:00Z",
  days: [
    {
      date: "2030-01-07",
      slots: [
        freeSlot,
        {
          startTime: "2030-01-07T09:00:00+02:00",
          endTime: "2030-01-07T10:00:00+02:00",
          status: "booked",
        },
      ],
    },
  ],
};

const bookingResponse: BookingResponse = {
  id: "booking-123",
  code: "USV-123",
  facility: { id: facility.id, name: facility.name },
  startTime: freeSlot.startTime,
  endTime: freeSlot.endTime,
  status: "confirmed",
};

function renderFacilityDetails(target: Facility = facility) {
  return render(
    <MemoryRouter initialEntries={[`/facilitati/${target.id}`]}>
      <Routes>
        <Route path="/facilitati/:id" element={<FacilityDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("facilități și creare de rezervări", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getFacilities).mockResolvedValue(facilitiesResponse);
    vi.mocked(getFacility).mockResolvedValue(facility);
    vi.mocked(getFacilityAvailability).mockResolvedValue(availability);
    vi.mocked(createBooking).mockResolvedValue(bookingResponse);
    vi.mocked(getPriceQuote).mockImplementation(async (facilityId, startTime): Promise<PriceQuote> => ({
      facilityId,
      startTime,
      priceTier: "full",
      price: { amount: 0, currency: "RON" },
      fullPrice: { amount: 0, currency: "RON" },
      reducedPrice: null,
      reducedRemaining: null,
      paymentTimeoutMinutes: 15,
      note: "Preț de test",
    }));
  });

  afterEach(() => {
    cleanup();
  });

  it("încarcă facilitățile și aplică filtrele de căutare, sport și dotări", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <FacilitiesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: facility.name })).toBeInTheDocument();

    await user.type(screen.getByLabelText("Caută o facilitate"), "Teren");
    await user.click(screen.getByRole("button", { name: "Fotbal" }));
    await user.click(screen.getByRole("checkbox", { name: "Vestiare" }));

    await waitFor(() => {
      expect(getFacilities).toHaveBeenLastCalledWith(
        expect.objectContaining({
          q: "Teren",
          sport: "football",
          amenities: ["changing_rooms"],
          includeUnavailable: true,
        }),
      );
    });
  });

  it("creează rezervarea pentru intervalul liber și afișează confirmarea", async () => {
    const user = userEvent.setup();
    renderFacilityDetails();

    const freeSlotButton = await screen.findByRole("button", { name: /Liber/ });
    expect(screen.getByRole("button", { name: /Ocupat/ })).toBeDisabled();
    await user.click(freeSlotButton);
    await user.click(screen.getByRole("button", { name: "Rezervă acest interval" }));
    await user.click(screen.getByRole("button", { name: "Confirmă rezervarea" }));

    expect(await screen.findByRole("heading", { name: "Rezervare confirmată" })).toBeInTheDocument();
    expect(screen.getByText("USV-123")).toBeInTheDocument();
    expect(createBooking).toHaveBeenCalledWith({
      facilityId: facility.id,
      startTime: freeSlot.startTime,
      endTime: freeSlot.endTime,
      expectedPrice: 0,
    });
  });

  it("afișează eroarea API dacă rezervarea nu poate fi creată", async () => {
    const user = userEvent.setup();
    vi.mocked(createBooking).mockRejectedValue(new Error("Intervalul nu mai este disponibil."));
    renderFacilityDetails();

    await user.click(await screen.findByRole("button", { name: /Liber/ }));
    await user.click(screen.getByRole("button", { name: "Rezervă acest interval" }));
    await user.click(screen.getByRole("button", { name: "Confirmă rezervarea" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Intervalul nu mai este disponibil.",
    );
    expect(createBooking).toHaveBeenCalledWith({
      facilityId: facility.id,
      startTime: freeSlot.startTime,
      endTime: freeSlot.endTime,
      expectedPrice: 0,
    });
  });

  it("arată locurile libere la bazin și rezervă o singură bandă", async () => {
    const user = userEvent.setup();
    const pool: Facility = {
      ...facility,
      id: "swimming-pool",
      name: "Bazin",
      sports: [{ code: "swimming", label: "Înot" }],
      amenities: [{ code: "swim_lanes", label: "Culoare de înot" }],
      capacity: 4,
    };
    const poolSlot = { ...freeSlot, capacity: 4, freeSpots: 2 };
    vi.mocked(getFacility).mockResolvedValue(pool);
    vi.mocked(getFacilityAvailability).mockResolvedValue({
      ...availability,
      facilityId: pool.id,
      days: [{ date: "2030-01-07", slots: [poolSlot] }],
    });
    vi.mocked(createBooking).mockResolvedValue({
      ...bookingResponse,
      facility: { ...bookingResponse.facility, id: pool.id, name: pool.name },
    });

    renderFacilityDetails(pool);

    expect(await screen.findByRole("img", { name: "Bazin" })).toBeInTheDocument();
    expect(await screen.findByText("2/4 benzi")).toBeInTheDocument();
    const poolSlotButton = screen.getByRole("button", { name: /2 din 4 benzi libere/ });
    expect(poolSlotButton).toHaveClass("bg-amber-50");
    await user.click(poolSlotButton);
    expect(screen.getByText("O bandă de înot")).toBeInTheDocument();
    expect(screen.getByText("2 din 4 benzi libere.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Rezervă o bandă" }));
    await user.click(screen.getByRole("button", { name: "Confirmă rezervarea" }));

    await waitFor(() => {
      expect(createBooking).toHaveBeenCalledWith({
        facilityId: pool.id,
        startTime: poolSlot.startTime,
        endTime: poolSlot.endTime,
        expectedPrice: 0,
      });
    });
  });
});
