// The booking dialog's per-stay tax field: labelled with the business
// country's own wording in the interface language (the climate resilience fee
// for Greece), else a neutral tourist or city tax label in that language.
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import BookingDialog from "./BookingDialog";
import type { Booking } from "./bookings-storage";
import { BusinessProvider } from "@/context/BusinessContext";
import { LANGUAGES, setLanguage, t, type Language } from "@/lib/i18n";
import { queryClient } from "@/lib/query-client";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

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
} as Booking;

// The neutral label, in the interface language a test switched to.
const neutral = () => t("Tourist or city tax");

/** The local service: the business `settings`, and a booking save. Returns what the dialog saved. */
function serve(settings: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
    Response.json(url.endsWith("settings.getSettings") ? settings : url.endsWith("bookings.upsertBooking") ? null : []),
  );
  vi.stubGlobal("fetch", fetchMock);
  return () => fetchMock.mock.calls.filter(([url]) => url === "/api/rpc/bookings.upsertBooking").map(([, init]) => JSON.parse(String(init?.body)));
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <BusinessProvider>
      <MemoryRouter>{children}</MemoryRouter>
    </BusinessProvider>
  </QueryClientProvider>
);

afterEach(() => queryClient.clear());

/** Opens a new booking: the stay's amounts are in its Payment section, on the same page as the rest. */
const openReservation = () => render(<BookingDialog open onClose={() => {}} />, { wrapper });

describe("the booking dialog's tourist tax field", () => {
  it.each([
    ["el", "Τέλος ανθεκτικότητας στην κλιματική κρίση"],
    ["en", "Climate resilience fee"],
  ] as const)("in %s, a Greek business file's field is its climate resilience fee", async (language, label) => {
    setLanguage(language);
    serve(GREECE);
    openReservation();

    expect(await screen.findByLabelText(label)).toBeInTheDocument();
  });

  it.each(["de", "fr", "es", "it"] as const)(
    "in %s, which the Greek wording does not cover, the field takes the neutral label",
    async (language) => {
      setLanguage(language);
      serve(GREECE);
      openReservation();

      // Once the settings are in, the label is the neutral one still.
      await waitFor(() => expect(screen.getByRole("combobox", { name: t("Currency") })).toHaveTextContent("EUR"));
      expect(screen.getByLabelText(neutral())).toBeInTheDocument();
      expect(screen.queryByText(/climate|κλιματική/i)).not.toBeInTheDocument();
    },
  );

  it.each(Object.keys(LANGUAGES) as Language[])(
    "in %s, a business file without local wording gets the neutral tourist or city tax label",
    async (language) => {
      setLanguage(language);
      serve({ currency: "CHF", touristTax: null });
      openReservation();

      expect(await screen.findByLabelText(neutral())).toBeInTheDocument();
    },
  );

  it("saves the amount typed as the booking's tourist tax", async () => {
    const saved = serve(GREECE);
    const user = userEvent.setup();
    render(<BookingDialog open onClose={() => {}} booking={BOOKING} />, { wrapper });
    const field = await screen.findByLabelText("Climate resilience fee");
    expect(field).toHaveValue(8);
    await user.clear(field);
    await user.type(field, "12.50");
    await user.click(screen.getByRole("button", { name: "Update Booking" }));

    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ id: "BKG-AAAA1111", touristTax: 12.5, totalPrice: 400 })]));
  });
});
