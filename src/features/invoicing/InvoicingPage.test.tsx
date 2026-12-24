import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { holdToConfirm } from "@/test/hold-to-confirm";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";
import { toastLinks } from "@/lib/toast-actions";
import { documentWording } from "@/shared/document-wording";
import InvoicingPage from "./InvoicingPage";

const ENGLISH = documentWording("en");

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
  issuerSnapshot: {},
  labels: { title: "Invoice", ...ENGLISH.labels, paymentMethods: ENGLISH.paymentMethods },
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

describe("the drafts that wait on the owner", () => {
  const issued = document("INV-AAAA0001", 100);
  const draft = document("INV-AAAA0002", 60, { documentNumber: null, version: 3 });
  const cancelled = document("INV-AAAA0003", 30, { cancelledAt: 1 });

  it("are what the Drafts to issue tile lists", async () => {
    serveRpc({ "invoices.listInvoices": [issued, draft, cancelled] });
    renderInApp(<MemoryRouter><InvoicingPage /></MemoryRouter>, { business: { currency: "EUR" } });
    await screen.findByRole("row", { name: /AAAA0001/ });

    await userEvent.click(screen.getByRole("button", { name: "Drafts to issue" }));

    await waitFor(() => expect(screen.queryByRole("row", { name: /AAAA0001/ })).not.toBeInTheDocument());
    expect(screen.getByRole("row", { name: /AAAA0002/ })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /AAAA0003/ })).not.toBeInTheDocument();
  });

  it("are what a link to them opens the list on, once", async () => {
    serveRpc({ "invoices.listInvoices": [issued, draft, cancelled] });
    renderInApp(<MemoryRouter initialEntries={[toastLinks.invoiceDrafts().to]}><InvoicingPage /></MemoryRouter>, { business: { currency: "EUR" } });

    expect(await screen.findByRole("row", { name: /AAAA0002/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("row", { name: /AAAA0001/ })).not.toBeInTheDocument());
    // The other tiles still open the whole list.
    await userEvent.click(screen.getByRole("button", { name: "Total invoiced" }));
    expect(await screen.findByRole("row", { name: /AAAA0001/ })).toBeInTheDocument();
  });

  it("are issued from their preview, which then shows the document with its number", async () => {
    const service = serveRpc({ "invoices.listInvoices": [issued, draft], "invoices.issueInvoice": { ...draft, documentNumber: "INV-00007", version: 4 } });
    renderInApp(<MemoryRouter><InvoicingPage /></MemoryRouter>, { business: { currency: "EUR" } });
    await userEvent.click(await screen.findByRole("row", { name: /AAAA0002/ }));
    const preview = await screen.findByRole("dialog", { name: "Invoice preview" });

    await holdToConfirm(within(preview).getByRole("button", { name: "Hold to issue" }));

    expect(await service.firstSent("invoices.issueInvoice")).toMatchObject({ id: "INV-AAAA0002", expectedVersion: 3 });
    expect((await within(preview).findAllByText(/INV-00007/)).length).toBeGreaterThan(0);
    expect(within(preview).queryByRole("button", { name: "Hold to issue" })).not.toBeInTheDocument();
  });

  it("offer no issuing on a document that has its number", async () => {
    serveRpc({ "invoices.listInvoices": [issued] });
    renderInApp(<MemoryRouter><InvoicingPage /></MemoryRouter>, { business: { currency: "EUR" } });
    await userEvent.click(await screen.findByRole("row", { name: /AAAA0001/ }));
    expect(within(await screen.findByRole("dialog", { name: "Invoice preview" })).queryByRole("button", { name: "Hold to issue" })).not.toBeInTheDocument();
  });
});
