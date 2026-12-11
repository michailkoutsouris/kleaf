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
vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/bookings-storage", () => ({
  saveBooking: (...args: unknown[]) => saveBookingMock(...args),
  updateBooking: (...args: unknown[]) => updateBookingMock(...args),
}));

const GREECE = {
  currency: "EUR",
  touristTax: { label: { el: "Τέλος ανθεκτικότητας στην κλιματική κρίση", en: "Climate resilience fee" } },
};

const BOOKING = {
  id: "BKG-AAAA1111",
  platform: "airbnb",
  platformBookingId: "",
  guestName: "Ann Guest",
  guestEmail: "",
  checkInDate: "2026-08-01",
  checkOutDate: "2026-08-05",
  numNights: 4,
  numGuests: 2,
  totalPrice: 400,
  currency: "EUR",
  netAmount: 400,
  touristTax: 8,
  bookingStatus: "confirmed",
  bookingDate: "2026-07-01",
  createdAt: Date.UTC(2026, 6, 1),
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

/** Opens a new booking: the stay's amounts are in its Payment section, on the same page as the rest. */
async function openReservation() {
  render(<BookingDialog open onClose={() => {}} />, { wrapper: MemoryRouter });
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
    render(<BookingDialog open onClose={() => {}} booking={BOOKING} />, { wrapper: MemoryRouter });
    const field = screen.getByLabelText("Climate resilience fee");
    expect(field).toHaveValue(8);
    await user.clear(field);
    await user.type(field, "12.50");
    await user.click(screen.getByRole("button", { name: "Update Booking" }));

    expect(updateBookingMock).toHaveBeenCalledWith(expect.objectContaining({ id: "BKG-AAAA1111" }), expect.objectContaining({ touristTax: 12.5, totalPrice: 400 }));
  });
});
