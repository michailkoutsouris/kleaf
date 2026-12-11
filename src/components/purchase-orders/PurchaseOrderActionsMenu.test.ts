import { describe, expect, it, vi } from "vitest";

import { purchaseOrderActions } from "@/components/purchase-orders/PurchaseOrderActionsMenu";
import type { PurchaseOrder } from "@/lib/purchase-orders-storage";

const options = {
  canReceive: false,
  canDelete: true,
  onStatusChange: vi.fn(),
  onApprove: vi.fn(),
  onReceive: vi.fn(),
  onDelete: vi.fn(),
};
const statusOption = (canApprove: boolean, availableStatuses: PurchaseOrder["status"][]) =>
  purchaseOrderActions({ id: "POR-1", status: "draft" } as PurchaseOrder, { ...options, canApprove, availableStatuses })
    .sections.find((section) => section.key === "status")!
    .options.find((option) => option.key === "status-ordered")!;

describe("purchaseOrderActions", () => {
  it("offers placing a draft directly, and says an order awaiting approval needs it first", () => {
    expect(statusOption(false, ["pending", "approved", "ordered"])).toMatchObject({ enabled: true });
    expect(statusOption(true, ["pending", "approved"])).toMatchObject({ enabled: false, reason: "Approve this order first." });
  });
});
