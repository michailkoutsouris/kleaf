import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RepairOrdersTable from "@/components/vehicles/RepairOrdersTable";
import { setLanguage } from "@/lib/i18n";
import type {
  RepairOrderRecord,
  VehicleRecord,
} from "@/lib/vehicles-storage";

const {
  completeRepairOrder,
  deleteRepairOrder,
  toast,
  updateRepairOrderStatus,
} = vi.hoisted(() => ({
  completeRepairOrder: vi.fn(),
  deleteRepairOrder: vi.fn(),
  toast: vi.fn(),
  updateRepairOrderStatus: vi.fn(),
}));

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast }),
}));

vi.mock("@/lib/vehicles-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/vehicles-storage")>();
  return {
    ...actual,
    completeRepairOrder,
    deleteRepairOrder,
    updateRepairOrderStatus,
  };
});

vi.mock("@/components/DeleteConfirmDialog", () => ({
  default: () => null,
}));

const vehicle: VehicleRecord = {
  id: "veh-uuid-1",
  publicId: "VEH-ROVE0001",
  ownership: "dealer_stock",
  make: "Toyota",
  model: "Corolla",
  licensePlate: "LFSTRO",
  createdAt: 1,
  updatedAt: 1,
};

const repairOrder: RepairOrderRecord = {
  id: "ROR-STK00001",
  publicId: "ROR-STK00001",
  vehiclePublicId: "VEH-ROVE0001",
  status: "in_progress",
  openedAt: "2026-05-08",
  totalAmount: 20,
  items: [
    {
      id: "ROI-ROITM001",
      publicId: "ROI-ROITM001",
      lineType: "part",
      inventoryItemPublicId: "ITM-ROITM001",
      description: "Oil filter",
      quantity: 2,
      unitPrice: 10,
      lineTotal: 20,
      consumedFromStock: false,
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

describe("RepairOrdersTable", () => {
  beforeEach(() => {
    setLanguage("en");
    toast.mockReset();
    completeRepairOrder.mockReset();
    updateRepairOrderStatus.mockReset();
    deleteRepairOrder.mockReset();
  });

  it("shows a destructive toast and clears acting state when local completion fails", async () => {
    const user = userEvent.setup();
    let rejectCompletion: ((error: Error) => void) | null = null;
    completeRepairOrder.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectCompletion = reject;
        }),
    );

    render(
      <RepairOrdersTable
        repairOrders={[repairOrder]}
        vehicles={[vehicle]}
        onEdit={vi.fn()}
        onChanged={vi.fn()}
      />,
    );

    const completeButton = screen.getByRole("button", {
      name: "Move to Completed",
    });
    const inProgressButton = screen.getByRole("button", {
      name: "Move to In Progress",
    });

    expect(inProgressButton).toBeDisabled();
    expect(completeButton).toBeEnabled();

    await user.click(completeButton);

    await waitFor(() => expect(completeRepairOrder).toHaveBeenCalledWith("ROR-STK00001"));
    await waitFor(() => expect(completeButton).toBeDisabled());

    rejectCompletion?.(new Error("Insufficient stock"));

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
    expect(screen.getByRole("button", { name: "Move to In Progress" })).toBeDisabled();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Move to Completed" }),
      ).toBeEnabled(),
    );
  });
});
