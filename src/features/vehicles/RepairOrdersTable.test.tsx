import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RepairOrdersTable from "./RepairOrdersTable";
import { queryClient } from "@/lib/query-client";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc } from "@/test/service";
import type {
  RepairOrderRecord,
  VehicleRecord,
} from "./vehicles-storage";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

/**
 * The local service: no staff (the technician column names staff from the
 * personnel list). A completion waits until the test answers it through
 * `answerCompletion`.
 */
let answerCompletion!: (reply: Response) => void;
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  service = serveRpc({
    "repairOrders.completeRepairOrder": () =>
      new Promise<Response>((resolve) => {
        answerCompletion = resolve;
      }),
  });
});

const vehicle = {
  id: "veh-uuid-1",
  publicId: "VEH-ROVE0001",
  ownership: "dealer_stock",
  make: "Toyota",
  model: "Corolla",
  licensePlate: "LFSTRO",
  createdAt: 1,
  updatedAt: 1,
} as VehicleRecord;

const repairOrder = {
  id: "ROR-STK00001",
  publicId: "ROR-STK00001",
  vehicleId: "VEH-ROVE0001",
  status: "in_progress",
  openedAt: "2026-05-08",
  totalAmount: 20,
  items: [
    {
      id: "ROI-ROITM001",
      publicId: "ROI-ROITM001",
      lineType: "part",
      inventoryItemId: "ITM-ROITM001",
      description: "Oil filter",
      quantity: 2,
      unitPrice: 10,
      lineTotal: 20,
      consumedFromStock: false,
    },
  ],
  createdAt: 1,
  updatedAt: 1,
  version: 4,
} as RepairOrderRecord;

describe("RepairOrdersTable", () => {
  it("shows a destructive toast and clears acting state when completion fails", async () => {
    const user = userEvent.setup();

    renderInApp(<RepairOrdersTable repairOrders={[repairOrder]} vehicles={[vehicle]} onEdit={vi.fn()} />);

    // Let the staff list land first: it rebuilds the columns, which closes an open status list.
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    // The status menu makes plain moves only: Completed is listed but disabled.
    const status = screen.getByRole("combobox", { name: "Status" });
    expect(status).toHaveTextContent("In progress");
    await user.click(status);
    expect(screen.getByRole("option", { name: "Completed" })).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");
    // Completing is the row's own button.
    await user.click(screen.getByRole("button", { name: "Complete repair order" }));

    await waitFor(() =>
      expect(service.sent("repairOrders.completeRepairOrder")).toEqual([expect.objectContaining({ id: "ROR-STK00001", expectedVersion: 4 })]),
    );
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Status" })).toBeDisabled());

    answerCompletion(refusal("HTTP_ERROR", "Insufficient stock", 409));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "Couldn't save changes",
        description: "Insufficient stock",
        variant: "destructive",
      }),
    );

    expect(toast).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: "Changes saved" }),
    );
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Status" })).toBeEnabled());
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveTextContent("In progress");
  });

  it("invoices an order from any list of them, a vehicle's own page included", async () => {
    const user = userEvent.setup();
    renderInApp(
      <MemoryRouter>
        <RepairOrdersTable related repairOrders={[repairOrder]} vehicles={[vehicle]} onEdit={vi.fn()} />
      </MemoryRouter>,
    );
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await user.click(screen.getByRole("button", { name: "Send for invoicing" }));

    const dialog = await screen.findByRole("dialog", { name: "Send for invoicing" });
    expect(dialog).toHaveTextContent("ROR-STK00001");
  });

  it("prints an open order as its estimate, from a vehicle's own page too, and a finished one not", async () => {
    const user = userEvent.setup();
    service.answer({
      "customers.getCustomer": { id: "CUS-1", fullName: "Eleni Vlachou" },
      "businessProfile.getBusinessProfile": { companyName: "Kleaf Workshop" },
      "settings.getSettings": { documentValidity: { requiresCertifiedChannel: true, notice: { text: { en: "NOT A TAX DOCUMENT" }, on: true } } },
    });
    const orders = [
      { ...repairOrder, customerId: "CUS-1" },
      { ...repairOrder, id: "ROR-DONE", publicId: "ROR-DONE", status: "completed" },
    ] as RepairOrderRecord[];
    renderInApp(<RepairOrdersTable related repairOrders={orders} vehicles={[vehicle]} onEdit={vi.fn()} />, { business: { currency: "EUR", documentLanguage: "en" } as never });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await user.click(screen.getByRole("button", { name: "Print repair order" }));

    const sheet = await screen.findByRole("article", { name: "Repair estimate ROR-STK00001" });
    expect(service.sent("customers.getCustomer")).toEqual([{ id: "CUS-1" }]);
    for (const text of ["NOT A TAX DOCUMENT", "Eleni Vlachou", "Toyota Corolla", "Oil filter"]) expect(sheet).toHaveTextContent(text);

    await user.click(screen.getByRole("combobox", { name: "Document language" }));
    await user.click(screen.getByRole("option", { name: "Deutsch" }));
    expect(await screen.findByRole("article", { name: "Kostenvoranschlag ROR-STK00001" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Email draft" })).toBeEnabled();
  });
});
