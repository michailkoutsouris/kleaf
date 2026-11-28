import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { InvoiceActionsDialog } from "@/components/invoicing/InvoiceActionsDialog";
import type { InvoiceRecord } from "@/lib/invoices-storage";

const issued = {
  publicId: "INV-1",
  documentKind: "invoice",
  documentNumber: 7,
  cancelledAt: null,
  customerSnapshot: { name: "Acme" },
} as unknown as InvoiceRecord;

describe("InvoiceActionsDialog", () => {
  it("offers Email draft for an issued document", () => {
    render(<InvoiceActionsDialog invoice={issued} credited={false} onClose={() => {}} onAction={vi.fn()} />);
    expect(screen.getByRole("radio", { name: /email draft/i })).toBeEnabled();
  });

  // A second render while the first is under way would open two save dialogs.
  it("holds Email draft back while the document's PDF is being rendered", () => {
    render(<InvoiceActionsDialog invoice={issued} credited={false} busy onClose={() => {}} onAction={vi.fn()} />);
    expect(screen.getByRole("radio", { name: /email draft/i })).toBeDisabled();
    expect(screen.getByText("The PDF is being prepared.")).toBeInTheDocument();
  });
});
