import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CloseRentalDialog from "./CloseRentalDialog";
import type { RentalAgreementRecord } from "./vehicles-storage";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

// The document it opens once saved has its own tests.
vi.mock("@/features/invoicing/InvoicePreview", () => ({ InvoicePreview: () => null }));

// Three days at 50, stored as 150 at pickup; it comes back two days late.
const rental = {
  id: "RNT-AAAABBBB", publicId: "RNT-AAAABBBB", version: 4, vehicleId: "VEH-1", customerId: "CUS-1",
  pickupAt: "2026-06-01T10:00", expectedReturnAt: "2026-06-04T10:00", dailyRate: 50, totalAmount: 150, currency: "EUR", agreementStatus: "active",
} as RentalAgreementRecord;

function open(rented = rental) {
  const service = serveRpc({ "invoices.createVehicleRentalInvoice": { id: "INV-1" } });
  renderInApp(
    <MemoryRouter>
      <CloseRentalDialog open onClose={() => {}} rental={rented} />
    </MemoryRouter>,
    { business: { currency: "EUR", timeZone: "Europe/Athens" } },
  );
  return service;
}

describe("closing a rental", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-06T09:00:00Z") });
    return () => vi.useRealTimers();
  });

  it("leaves a late return's amount to the service, and says what it will be", async () => {
    const service = open();

    expect(await screen.findByText(/^Leave empty to charge the days until the return at the daily rate: €250/)).toBeInTheDocument();
    expect(screen.getByLabelText("Total amount")).toHaveDisplayValue("");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));

    const sent = await service.firstSent("invoices.createVehicleRentalInvoice");
    expect(sent).toMatchObject({ id: "RNT-AAAABBBB", expectedVersion: 4 });
    expect(sent).not.toHaveProperty("finalAmount");
  });

  it("sends the amount typed instead", async () => {
    const service = open();

    await userEvent.type(await screen.findByLabelText("Total amount"), "180");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));

    expect(await service.firstSent("invoices.createVehicleRentalInvoice")).toMatchObject({ finalAmount: 180 });
  });

  it("empties the damage notes it was filled with", async () => {
    const service = open({ ...rental, damageNotes: "Scratch" });

    await userEvent.clear(await screen.findByLabelText("Damage notes"));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));

    expect(await service.firstSent("invoices.createVehicleRentalInvoice")).toMatchObject({ damageNotes: null });
  });
});
