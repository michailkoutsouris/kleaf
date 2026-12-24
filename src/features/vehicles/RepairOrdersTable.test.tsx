import { screen, waitFor, within } from "@testing-library/react";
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

  it("prints an order the customer has not accepted as its estimate, any other as the workshop's job card, and a cancelled one not", async () => {
    const user = userEvent.setup();
    service.answer({
      "customers.getCustomer": { id: "CUS-1", fullName: "Eleni Vlachou" },
      "businessProfile.getBusinessProfile": { companyName: "Kleaf Workshop" },
      "personnel.listPersonnel": [{ id: "PER-1", fullName: "Nikolaos Doe", preferredName: "Nikos" }],
      "locations.listLocations": [{ id: "LOC-1", name: "Garage" }],
      "repairOrders.listJobHours": [{ id: "JHR-1", repairOrderId: "ROR-WORK", personnelId: "PER-1", personName: "Nikolaos Doe", date: "2026-12-23", hours: 2.5, notes: "Front axle" }],
      "settings.getSettings": { documentValidity: { requiresCertifiedChannel: true, notice: { text: { en: "NOT A TAX DOCUMENT" }, on: true } } },
    });
    const order = (publicId: string, status: string) => ({ ...repairOrder, id: publicId, publicId, status, customerId: "CUS-1", technicianId: "PER-1", locationId: "LOC-1", currency: "EUR" }) as RepairOrderRecord;
    const orders = [order("ROR-ESTIMATE", "estimate"), order("ROR-WORK", "in_progress"), order("ROR-DONE", "invoiced"), order("ROR-CANCELLED", "cancelled")];
    renderInApp(<RepairOrdersTable related repairOrders={orders} vehicles={[vehicle]} onEdit={vi.fn()} />, { business: { currency: "EUR", documentLanguage: "en" } as never });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    const menu = async (id: string) => {
      await user.click(within(screen.getByRole("row", { name: new RegExp(id) })).getByRole("button", { name: "More actions" }));
      return screen.findByRole("menuitem", { name: /^Print repair order/ });
    };
    const print = async (id: string) => user.click(await menu(id));
    const close = () => user.click(screen.getByRole("button", { name: "Close" }));
    expect(await menu("ROR-CANCELLED")).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");

    await print("ROR-ESTIMATE");
    const sheet = await screen.findByRole("article", { name: "Repair estimate ROR-ESTIMATE" });
    expect(service.sent("customers.getCustomer")).toEqual([{ id: "CUS-1" }]);
    for (const text of ["NOT A TAX DOCUMENT", "Eleni Vlachou", "Toyota Corolla", "Oil filter", "€20.00"]) expect(sheet).toHaveTextContent(text);
    await user.click(screen.getByRole("combobox", { name: "Document language" }));
    await user.click(screen.getByRole("option", { name: "Deutsch" }));
    expect(await screen.findByRole("article", { name: "Kostenvoranschlag ROR-ESTIMATE" })).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "What to print" }));
    await user.click(screen.getByRole("option", { name: "Job card" }));
    expect(await screen.findByRole("article", { name: "Arbeitskarte ROR-ESTIMATE" })).toBeInTheDocument();
    await close();

    await print("ROR-WORK");
    const card = await screen.findByRole("article", { name: "Job card ROR-WORK" });
    for (const text of ["Oil filter", "Technician Nikos", "Garage", "Hours worked", "23/12/2026 · Front axle", "2.5"]) expect(card).toHaveTextContent(text);
    expect(card).not.toHaveTextContent("€");
    // Who worked on it reads as the technician does, not as a second person.
    expect(card).not.toHaveTextContent("Nikolaos");
    expect(screen.getByRole("combobox", { name: "What to print" })).toHaveTextContent("Job card");
    await close();

    // Nothing is left to estimate on a finished order.
    await print("ROR-DONE");
    expect(await screen.findByRole("article", { name: "Job card ROR-DONE" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "What to print" })).toBeNull();
  });
});
