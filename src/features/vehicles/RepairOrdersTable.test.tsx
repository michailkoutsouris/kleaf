import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RepairOrdersTable from "./RepairOrdersTable";
import { queryClient } from "@/lib/query-client";
import type {
  RepairOrderRecord,
  VehicleRecord,
} from "./vehicles-storage";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

/**
 * The local service: no staff (the technician column names staff from the
 * personnel list). A completion waits until the test answers it through
 * `answerCompletion`; every write is kept in `writes`.
 */
let writes: Array<{ rpc: string; args: Record<string, unknown> }> = [];
let answerCompletion!: (reply: Response) => void;
beforeEach(() => {
  writes = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      if (rpc.includes(".list")) return Response.json([]);
      writes.push({ rpc, args: JSON.parse(String(init.body)) });
      return new Promise<Response>((resolve) => {
        answerCompletion = resolve;
      });
    }),
  );
});
afterEach(() => queryClient.clear());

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

    render(
      <QueryClientProvider client={queryClient}>
        <RepairOrdersTable repairOrders={[repairOrder]} vehicles={[vehicle]} onEdit={vi.fn()} />
      </QueryClientProvider>,
    );

    // Let the staff list land first: it rebuilds the columns, which closes an open status list.
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    // The row's status reads as its badge and opens the statuses to move to.
    const status = screen.getByRole("combobox", { name: "Status" });
    expect(status).toHaveTextContent("In Progress");
    await user.click(status);
    await user.click(screen.getByRole("option", { name: "Completed" }));

    await waitFor(() =>
      expect(writes).toEqual([
        {
          rpc: "repairOrders.completeRepairOrder",
          args: expect.objectContaining({ id: "ROR-STK00001", expectedVersion: 4 }),
        },
      ]),
    );
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Status" })).toBeDisabled());

    answerCompletion(Response.json({ code: "HTTP_ERROR", message: "Insufficient stock" }, { status: 409 }));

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
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveTextContent("In Progress");
  });
});
