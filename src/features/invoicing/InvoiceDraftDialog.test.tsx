import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import InvoiceDraftDialog from "./InvoiceDraftDialog";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { RpcError } from "@/lib/rpc-client";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";
import { queryClient, rpcQueryKey } from "@/lib/query-client";
import { documentWording } from "@/shared/document-wording";
import type { InvoiceRecord } from "./invoices-storage";

const toastMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastMock(...args) }));

const ENGLISH = documentWording("en");

// The invoice the service answers with once it is issued.
const document = {
  id: "INV-AAAABBBB",
  publicId: "INV-AAAABBBB",
  documentNumber: "INV-00001",
  sourceType: "customer_sale",
  documentKind: "invoice",
  status: "issued",
  language: "en",
  issueDate: "2026-11-25",
  currency: "EUR",
  paymentMethod: "card",
  issuerSnapshot: { name: "Example Workshop Ltd" },
  customerSnapshot: { name: "Example Customer Ltd" },
  lineItems: [
    { id: "SLI-AAAABBBB", description: "Service", quantity: 1, unitPrice: 124, discountAmount: 0, vatRate: 24, netAmount: 100, vatAmount: 24, grossAmount: 124 },
  ],
  totals: { netAmount: 100, vatAmount: 24, discountAmount: 0, grossAmount: 124, payableAmount: 124, currency: "EUR" },
  labels: { title: "Invoice", ...ENGLISH.labels, paymentMethods: ENGLISH.paymentMethods },
  sourceMetadata: [],
  createdAt: 1_764_028_800_000,
} as unknown as InvoiceRecord;

// The business's bank account, which a payable document prints with its RF reference.
const payment = { iban: "DE89 3704 0044 0532 0130 00", beneficiary: "Example Workshop Ltd", bic: null };

function open(props: Partial<Parameters<typeof InvoiceDraftDialog>[0]> = {}) {
  const onConfirm = vi.fn().mockResolvedValue(document);
  // In the cache already: the hold runs on fake timers, which would strand a fetch started under them.
  queryClient.setQueryData(rpcQueryKey("settings.getSettings"), { version: 1, payment });
  renderInApp(
    <MemoryRouter>
      <InvoiceDraftDialog open onClose={() => {}} title="Send for invoicing" onConfirm={onConfirm} {...props} />
    </MemoryRouter>,
  );
  return onConfirm;
}

describe("the invoicing dialog", () => {
  it("starts from the type its source gives, for a customer deleted since", () => {
    queryClient.setQueryData(rpcQueryKey("customers.getCustomer", { id: "CUS-GONE0001" }), null);
    open({ customerId: "CUS-GONE0001", customerType: "business" });
    expect(screen.getByRole("combobox", { name: "Document" })).toHaveTextContent("Invoice");
  });

  it("pre-selects the document the customer's type calls for, and the owner can switch it before issuing", async () => {
    const user = userEvent.setup();
    queryClient.setQueryData(rpcQueryKey("customers.getCustomer", { id: "CUS-PRIVATE1" }), { id: "CUS-PRIVATE1", customerType: "individual" });
    const onConfirm = open({ customerId: "CUS-PRIVATE1" });

    expect(screen.getByRole("combobox", { name: "Document" })).toHaveTextContent("Receipt");
    // No other control's name contains "Document", so the select is found by its name alone.
    expect(screen.getAllByRole("combobox", { name: /Document/ })).toHaveLength(1);
    expect(screen.getByRole("combobox", { name: "Invoice language" })).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "Document" }));
    await user.click(await screen.findByRole("option", { name: "Invoice" }));
    await holdToConfirm(screen.getByRole("button", { name: "Hold to issue" }));

    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ kind: "invoice", draft: false }));
  });

  it("saves a draft, a receipt for a walk-in", async () => {
    const user = userEvent.setup();
    const onConfirm = open();

    await user.click(screen.getByRole("button", { name: "Save draft" }));

    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ kind: "receipt", draft: true }));
  });

  // Regression: the document the sale had already came back as "Invoice created", or "Draft saved".
  it.each(["Save draft", "Hold to issue"])("says that the sale has a document already, with its number: %s", async (button) => {
    const service = serveRpc({ "invoices.updateInvoiceLanguage": { ...document, language: "de" } });
    const onConfirm = open();
    onConfirm.mockResolvedValue({ ...document, existed: true });

    if (button === "Save draft") await userEvent.click(screen.getByRole("button", { name: button }));
    else await holdToConfirm(screen.getByRole("button", { name: button }));

    const told = await screen.findByRole("dialog", { name: "The sale already has INV-00001" });
    expect(toastMock).toHaveBeenLastCalledWith(expect.objectContaining({ title: "The sale already has INV-00001", description: "No new document was made." }));
    // It still does once its language is changed there.
    await userEvent.click(within(told).getByRole("combobox", { name: "Invoice language" }));
    await userEvent.click(await screen.findByRole("option", { name: "Deutsch" }));
    await service.firstSent("invoices.updateInvoiceLanguage");
    await waitFor(() => expect(within(told).getByRole("combobox", { name: "Invoice language" })).toHaveTextContent("Deutsch"));
    expect(told).toHaveAccessibleName("The sale already has INV-00001");
  });

  it("dates the document on the source's day (a sale, a return) when given one", async () => {
    const user = userEvent.setup();
    const onConfirm = open({ issueDate: "2026-11-30" });

    await user.click(screen.getByRole("button", { name: "Save draft" }));

    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ issueDate: "2026-11-30" }));
  });

  it("names the business profile details issuing still needs, and leads to the business profile", async () => {
    const onConfirm = open();
    onConfirm.mockRejectedValue(
      new RpcError({ status: 409, code: "BUSINESS_PROFILE_INCOMPLETE", message: "Fill in…", details: { missing: ["taxId", "postalCode"] } }),
    );

    await holdToConfirm(screen.getByRole("button", { name: "Hold to issue" }));

    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: "destructive",
        description: "Fill in your business profile to issue documents: Tax ID, Postal code. You can save this one as a draft meanwhile.",
        actions: [{ label: "Business profile", to: "/settings/organization", link: { to: "businessProfile" } }],
      }),
    );
  });

  it("asks for a payment method when the source records none, starting from the one given", async () => {
    const onConfirm = open({ paymentMethod: "card" });

    expect(screen.getByRole("combobox", { name: "Payment method" })).toHaveTextContent("Card");
    await holdToConfirm(screen.getByRole("button", { name: "Hold to issue" }));

    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ paymentMethod: "card", draft: false }));
    // The issued invoice shows as it prints, bank account included, ready to save, email, print or open.
    const sheet = await screen.findByRole("article", { name: /INV-00001/ });
    await waitFor(() => expect(sheet).toHaveTextContent(payment.iban));
    expect(screen.getByRole("button", { name: "Save PDF" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Email draft" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Print" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "View invoice" })).toBeInTheDocument();
  });

  it("holds customer-delivery actions back on a draft preview and explains why", async () => {
    const onConfirm = open();
    onConfirm.mockResolvedValueOnce({ ...document, documentNumber: undefined, status: "draft" } as unknown as InvoiceRecord);

    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));

    expect(await screen.findByText("Issue the document first.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save PDF" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Email draft" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Print" })).toBeDisabled();
  });

  it("does nothing more when the source's own answers stop it", async () => {
    const onConfirm = open();
    onConfirm.mockResolvedValue(null);

    await holdToConfirm(screen.getByRole("button", { name: "Hold to issue" }));

    expect(toastMock).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Invoice created" }));
    expect(screen.queryByRole("button", { name: "View invoice" })).not.toBeInTheDocument();
  });
});
