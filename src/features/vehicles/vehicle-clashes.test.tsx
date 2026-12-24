// The rental and repair order dialogs warn of what the vehicle's dates run into, and save all the same.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RentalAgreementDialog from "./RentalAgreementDialog";
import RepairOrderDialog from "./RepairOrderDialog";
import type { RentalAgreementRecord, RepairOrderRecord } from "./vehicles-storage";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const rental = (publicId: string, pickupAt: string, expectedReturnAt: string, more: Partial<RentalAgreementRecord> = {}) =>
  ({ id: publicId, publicId, version: 2, vehicleId: "VEH-1", customerId: "CUS-1", pickupAt, expectedReturnAt, dailyRate: 40, currency: "EUR", agreementStatus: "reserved", paymentStatus: "unpaid", ...more }) as RentalAgreementRecord;
const order = (publicId: string, openedAt: string) =>
  ({ id: publicId, publicId, version: 5, vehicleId: "VEH-1", customerId: null, status: "in_progress", openedAt, items: [] }) as unknown as RepairOrderRecord;

const lists = (rentals: RentalAgreementRecord[], orders: RepairOrderRecord[]) =>
  serveRpc({
    "rentalAgreements.listRentalAgreements": rentals,
    "repairOrders.listRepairOrders": orders as never,
    "customers.listCustomers": [{ id: "CUS-1", fullName: "Eleni Vlachou" }],
    "vehicles.listVehicles": [{ publicId: "VEH-1", make: "Fiat", model: "Ducato", ownership: "rental_fleet" }],
  });
const business = { currency: "EUR", timeZone: "Europe/Athens" };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T10:00:00Z") });
  return () => vi.useRealTimers();
});

describe("the vehicle dialogs' double booking warning", () => {
  it("names the rental a rental runs into until its dates move, and never stops the save", async () => {
    const mine = rental("RNT-2", "2026-12-28T10:00", "2026-12-31T10:00");
    const service = lists([mine, rental("RNT-1", "2026-12-26T10:00", "2026-12-28T18:00")], []);
    const user = userEvent.setup();
    renderInApp(<RentalAgreementDialog open onClose={() => {}} rental={mine} />, { business });

    const warning = await screen.findByText(/^This vehicle is rented out at that time: Eleni Vlachou \(Dec 26, 2026.* 10:00\sAM – Dec 28, 2026.* 6:00\sPM\)\.$/);
    expect(screen.getByRole("button", { name: /^Pickup/ })).toHaveAccessibleDescription(expect.stringContaining(warning.textContent!));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await service.firstSent("rentalAgreements.upsertRentalAgreement")).toMatchObject({ id: "RNT-2", pickupAt: "2026-12-28T10:00" });

    await user.click(screen.getByRole("button", { name: /^Pickup/ }));
    await user.click(screen.getByRole("button", { name: /December 29, 2026/ }));
    await waitFor(() => expect(screen.queryByText(/rented out at that time/)).toBeNull());
  });

  it("says that a rental's vehicle is still out, or in for repair", async () => {
    lists([rental("RNT-1", "2026-12-10T10:00", "2026-12-20T10:00", { agreementStatus: "active" })], [order("ROR-1", "2026-12-21")]);
    renderInApp(<RentalAgreementDialog open onClose={() => {}} rental={rental("RNT-2", "2026-12-24T18:00", "2026-12-26T18:00")} />, { business });

    expect(await screen.findByText(/^This vehicle is late and still out on rental: Eleni Vlachou \(Dec 10, .*\)\. This vehicle has an open repair order: ROR-1 \(Dec 21, 2026\)\.$/)).toBeInTheDocument();
  });

  it("names the rental and the open order a repair order runs into, until the day it opened moves", async () => {
    const mine = order("ROR-2", "2026-12-27");
    const service = lists([rental("RNT-1", "2026-12-26T10:00", "2026-12-28T18:00")], [mine, order("ROR-1", "2026-12-21")]);
    const user = userEvent.setup();
    renderInApp(<RepairOrderDialog open onClose={() => {}} repairOrder={mine} />, { business });

    const warning = await screen.findByText(/^This vehicle is rented out at that time: Eleni Vlachou .* This vehicle has an open repair order: ROR-1 \(Dec 21, 2026\)\.$/);
    expect(screen.getByRole("combobox", { name: /^Vehicle/ })).toHaveAccessibleDescription(warning.textContent!);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await service.firstSent("repairOrders.upsertRepairOrder")).toMatchObject({ id: "ROR-2", openedAt: "2026-12-27" });

    await user.click(screen.getByRole("button", { name: /^Opened/ }));
    await user.click(screen.getByRole("button", { name: /December 29, 2026/ }));
    await waitFor(() => expect(screen.queryByText(/rented out at that time/)).toBeNull());
    expect(screen.getByText("This vehicle has an open repair order: ROR-1 (Dec 21, 2026).")).toBeInTheDocument();
  });
});
