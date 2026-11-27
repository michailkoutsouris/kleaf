// The booking dialog's per-stay tax field: labelled with the business
// country's own wording in the interface language (the climate resilience fee
// for Greece), else a neutral tourist or city tax label in that language.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import BookingDialog from "@/components/bookings/BookingDialog";
import { setLanguage, type Language } from "@/lib/i18n";

const saveBookingMock = vi.hoisted(() => vi.fn());
const updateBookingMock = vi.hoisted(() => vi.fn());
const settings = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: settings.current }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/storage", () => ({
  saveBooking: (...args: unknown[]) => saveBookingMock(...args),
  updateBooking: (...args: unknown[]) => updateBookingMock(...args),
}));

const GREECE = {
  currency: "EUR",
  touristTax: { label: { el: "Τέλος ανθεκτικότητας στην κλιματική κρίση", en: "Climate resilience fee" } },
};

const BOOKING = {
  id: "BKG-AAAA1111",
  store_id: 0,
  platform: "airbnb",
  platform_booking_id: "",
  guest_name: "Ann Guest",
  guest_email: "",
  check_in_date: "2026-08-01",
  check_out_date: "2026-08-05",
  num_nights: 4,
  num_guests: 2,
  total_price: 400,
  currency: "EUR",
  tourist_tax: 8,
  booking_date: "2026-07-01",
  created_at: "2026-07-01T00:00:00.000Z",
};

const NEUTRAL: Record<Language, string> = {
  en: "Tourist or city tax",
  el: "Τουριστικός ή δημοτικός φόρος",
  de: "Kurtaxe oder Übernachtungssteuer",
  fr: "Taxe de séjour",
  es: "Tasa turística o municipal",
  it: "Imposta di soggiorno",
};

beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    scrollIntoView: () => {},
  });
});

beforeEach(() => {
  saveBookingMock.mockReset().mockResolvedValue(undefined);
  updateBookingMock.mockReset().mockResolvedValue(undefined);
});
afterEach(() => setLanguage("en"));

/** Opens a new booking's Reservation tab, where the stay's amounts are. */
async function openReservation() {
  const user = userEvent.setup();
  render(<BookingDialog open onClose={() => {}} onUpdate={() => {}} />, { wrapper: MemoryRouter });
  await user.click(screen.getByRole("tab", { name: /Reservation|Κράτηση|Reservierung|Réservation|Reserva|Prenotazione/ }));
  return user;
}

describe("the booking dialog's tourist tax field", () => {
  it.each([
    ["el", "Τέλος ανθεκτικότητας στην κλιματική κρίση"],
    ["en", "Climate resilience fee"],
  ] as const)("in %s, a Greek business file's field is its climate resilience fee", async (language, label) => {
    setLanguage(language);
    settings.current = GREECE;
    await openReservation();

    expect(screen.getByLabelText(label)).toBeInTheDocument();
  });

  it.each(["de", "fr", "es", "it"] as const)(
    "in %s, which the Greek wording does not cover, the field takes the neutral label",
    async (language) => {
      setLanguage(language);
      settings.current = GREECE;
      await openReservation();

      expect(screen.getByLabelText(NEUTRAL[language])).toBeInTheDocument();
      expect(screen.queryByText(/climate|κλιματική/i)).not.toBeInTheDocument();
    },
  );

  it.each(Object.keys(NEUTRAL) as Language[])(
    "in %s, a business file without local wording gets the neutral tourist or city tax label",
    async (language) => {
      setLanguage(language);
      settings.current = { currency: "CHF", touristTax: null };
      await openReservation();

      expect(screen.getByLabelText(NEUTRAL[language])).toBeInTheDocument();
    },
  );

  it("saves the amount typed as the booking's tourist tax", async () => {
    settings.current = GREECE;
    const user = userEvent.setup();
    render(<BookingDialog open onClose={() => {}} onUpdate={() => {}} booking={BOOKING} />, { wrapper: MemoryRouter });
    await user.click(screen.getByRole("tab", { name: "Reservation" }));
    const field = screen.getByLabelText("Climate resilience fee");
    expect(field).toHaveValue(8);
    await user.clear(field);
    await user.type(field, "12.50");
    await user.click(screen.getByRole("button", { name: "Update Booking" }));

    expect(updateBookingMock).toHaveBeenCalledWith("BKG-AAAA1111", expect.objectContaining({ tourist_tax: 12.5, total_price: 400 }));
  });
});
