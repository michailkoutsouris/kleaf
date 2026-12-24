import { screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";
import InvoicingPage from "./InvoicingPage";

type Invoice = NonNullable<RpcFixture<"invoices.listInvoices">>[number];

const document = (publicId: string, amount: number, more: Partial<Invoice> = {}): Invoice => ({
  publicId,
  documentNumber: publicId.replace("INV-", "No. "),
  documentKind: "invoice",
  sourceType: "customer_sale",
  issueDate: "2026-12-10",
  currency: "EUR",
  language: "en",
  createdAt: Date.parse("2026-12-10T09:00:00.000Z"),
  customerSnapshot: { name: "Anna" },
  lineItems: [],
  totals: { netAmount: amount, vatAmount: 0, discountAmount: 0, grossAmount: amount, payableAmount: amount, currency: "EUR" },
  labels: { title: "Invoice" },
  sourceMetadata: [],
  ...more,
} as Invoice);

afterEach(() => void vi.useRealTimers());

describe("the Invoicing page's amounts", () => {
  // Regression: a credit note was added to what was invoiced, and drafts and cancelled documents counted too.
  it("take a credit note off, and leave out drafts and cancelled documents", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z"), toFake: ["Date"] });
    serveRpc({
      "invoices.listInvoices": [
        document("INV-AAAA0001", 100),
        document("INV-AAAA0002", 60, { issueDate: "2026-11-30" }),
        document("INV-AAAA0003", 30, { documentKind: "credit_note", sourceType: "invoice_credit", relatedInvoiceId: "INV-AAAA0001" }),
        document("INV-AAAA0004", 500, { documentNumber: null }),
        document("INV-AAAA0005", 900, { cancelledAt: Date.parse("2026-12-11T09:00:00.000Z") }),
      ],
    });
    renderInApp(<MemoryRouter><InvoicingPage /></MemoryRouter>, { business: { currency: "EUR" } });

    expect(await screen.findByRole("button", { name: "Total invoiced" })).toHaveAccessibleDescription(/130\.00/);
    expect(screen.getByRole("button", { name: "Invoiced this month" })).toHaveAccessibleDescription(/70\.00/);
    const credit = screen.getByRole("row", { name: /AAAA0003/ });
    expect(within(credit).getByText(/^[-−].*30\.00/)).toBeInTheDocument();
  });
});
