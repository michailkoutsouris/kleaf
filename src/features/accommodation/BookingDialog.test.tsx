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
import { serveRpc } from "@/test/service";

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
  const service = serveRpc({ "settings.getSettings": settings, "bookings.upsertBooking": null as never });
  return () => service.sent("bookings.upsertBooking");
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
  // de/fr/es/it: the Greek wording has no text in them, so it reads in English (the pickWording rule).
  it.each([
    ["el", "Τέλος ανθεκτικότητας στην κλιματική κρίση"],
    ["en", "Climate resilience fee"],
    ["de", "Climate resilience fee"],
    ["fr", "Climate resilience fee"],
    ["es", "Climate resilience fee"],
    ["it", "Climate resilience fee"],
  ] as const)("in %s, a Greek business file's field is its climate resilience fee", async (language, label) => {
    setLanguage(language);
    serve(GREECE);
    openReservation();

    expect(await screen.findByLabelText(label)).toBeInTheDocument();
  });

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
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ id: "BKG-AAAA1111", touristTax: 12.5, totalPrice: 400 })]));
  });
});

describe("the booking dialog's double booking warning", () => {
  const stay = (id: string, more: Partial<Booking>) => ({ ...BOOKING, id, version: 1, ...more }) as Booking;

  it("names the stay on the same nights until the dates move, and never stops the save", async () => {
    const mine = stay("BKG-MINE", { propertyName: "Sea view" });
    const service = serveRpc({
      "settings.getSettings": GREECE as never,
      "bookings.listBookings": [mine, stay("BKG-1", { propertyName: "sea view", guestName: "Nikos", checkInDate: "2026-07-30", checkOutDate: "2026-08-02" }), stay("BKG-2", { propertyName: "Garden" })],
    });
    const user = userEvent.setup();
    render(<BookingDialog open onClose={() => {}} booking={mine} />, { wrapper });

    const warning = await screen.findByText("Sea view is already booked on these nights: Nikos (07/30/2026 – 08/02/2026).");
    expect(screen.getByRole("button", { name: /^Check-in/ })).toHaveAccessibleDescription(expect.stringContaining(warning.textContent!));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await service.firstSent("bookings.upsertBooking")).toMatchObject({ id: "BKG-MINE", checkInDate: "2026-08-01" });

    await user.click(screen.getByRole("button", { name: /^Check-in/ }));
    await user.click(screen.getByRole("button", { name: /August 2, 2026/ }));
    await waitFor(() => expect(screen.queryByText(/already booked/)).toBeNull());
  });

  it("asks for the listing name when neither stay has one, and names the first few", async () => {
    serveRpc({
      "settings.getSettings": GREECE as never,
      "bookings.listBookings": ["A", "B", "C", "D", "E"].map((guestName) => stay(`BKG-${guestName}`, { guestName })),
    });
    render(<BookingDialog open onClose={() => {}} booking={BOOKING} />, { wrapper });

    expect(await screen.findByText(/^These nights are already booked: A \(.*\); B \(.*\); C \([^;]*\); 2 more\. With more than one place, give each stay its listing name\.$/)).toBeInTheDocument();
  });
});
