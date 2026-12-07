import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { InvoiceActionsMenu } from "@/components/invoicing/InvoiceActionsMenu";
import type { InvoiceRecord } from "@/lib/invoices-storage";

const issued = {
  publicId: "INV-1",
  documentKind: "invoice",
  documentNumber: 7,
  cancelledAt: null,
  customerSnapshot: { name: "Acme" },
} as unknown as InvoiceRecord;

describe("InvoiceActionsMenu", () => {
  it("offers Email draft for an issued document and runs it once the menu closes", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(<InvoiceActionsMenu invoice={issued} credited={false} onAction={onAction} />);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    const email = screen.getByRole("menuitem", { name: /email draft/i });
    expect(email).not.toHaveAttribute("aria-disabled");
    await user.click(email);
    expect(onAction).toHaveBeenCalledWith("email", issued);
  });

  // A second render while the first is under way would open two save dialogs.
  it("holds Email draft back while the document's PDF is being rendered, and says why", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(<InvoiceActionsMenu invoice={issued} credited={false} busy onAction={onAction} />);

    await user.click(screen.getByRole("button", { name: "More actions" }));
    const email = screen.getByRole("menuitem", { name: /email draft/i });
    expect(email).toHaveAttribute("aria-disabled", "true");
    expect(email).toHaveAttribute("data-tip", "The PDF is being prepared.");
    await user.click(email);
    expect(onAction).not.toHaveBeenCalled();
  });
});
