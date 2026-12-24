import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toast } from "@/lib/toast";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { renderInApp } from "@/test/render";
import { saleFixture } from "@/test/sale-fixture";
import { serveRpc } from "@/test/service";
import { ReturnsDialog } from "./ReturnsDialog";
import type { CustomerSaleRecord, ReturnOptions } from "./sales-storage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

type Line = ReturnOptions["lines"][number];

const stock = (fields: Partial<Line["stock"][number]>): Line["stock"][number] => ({ itemId: "ITM-1", name: "Filter", quantity: 2, returned: 0, part: false, trackingMode: null, known: false, serials: [], lots: [], ...fields });
const line = (fields: Partial<Line>): Line => ({
  id: "SLI-FILTER", name: "Oil filter", unitLabel: null, quantity: 4, netAmount: 48, taxAmount: 0, lineTotal: 48, taxes: [], returned: [],
  stock: [stock({ quantity: 4 })],
  ...fields,
});

let service: ReturnType<typeof serveRpc>;
let options: ReturnOptions;
let refuseCredit = false;
beforeEach(() => {
  refuseCredit = false;
  options = { document: null, lines: [line({})] };
  service = serveRpc({
    "customerSales.getReturnOptions": () => options,
    "customerSales.recordReturn": () => ({ ...sale(), returnId: "RET-1" }),
    "customerSales.deleteReturn": () => sale(),
    "invoices.createCreditNote": () => {
      if (refuseCredit) throw new Error("Fill in the business profile before issuing");
      return { documentNumber: "CRN-00001" };
    },
  });
});

const sale = (fields: Partial<CustomerSaleRecord> = {}) => saleFixture({ id: "SAL-1", version: 3, customerName: "Eleni", date: "2026-01-01", amount: 48, paidAmount: 48, currency: "EUR", ...fields } as never);
const open = (record = sale()) => renderInApp(<ReturnsDialog open onClose={() => {}} sale={record} />, { business: { currency: "EUR" } });
const howMany = (name = /Oil filter/) => screen.findByRole("spinbutton", { name });
const record = () => userEvent.click(screen.getByRole("button", { name: "Record return" }));

describe("ReturnsDialog", () => {
  it("works out what goes back to the customer, and records it with the way it is paid back", async () => {
    open();
    await userEvent.type(await howMany(), "1");
    expect(screen.getByText("To pay back").closest("div")).toHaveTextContent("€12.00");
    await record();
    await waitFor(() =>
      expect(service.sent("customerSales.recordReturn")).toEqual([expect.objectContaining({ id: "SAL-1", expectedVersion: 3, lines: [{ id: "SLI-FILTER", quantity: 1 }], refundMethod: "cash" })]),
    );
    expect(service.calls()).not.toContain("invoices.createCreditNote");
  });

  it("lowers what is owed before anything is paid back, and sends no method when nothing is", async () => {
    open(sale({ paidAmount: 20, paymentStatus: "partial" }));
    await userEvent.type(await howMany(), "2");
    expect(screen.getByText("Lowers what is owed").closest("div")).toHaveTextContent("€24.00");
    expect(screen.getByText("To pay back").closest("div")).toHaveTextContent("€0.00");
    expect(screen.queryByLabelText("Paid back by")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Damaged/ }));
    await record();
    await waitFor(() => expect(service.sent("customerSales.recordReturn")[0]).toMatchObject({ lines: [{ quantity: 2, damaged: true }] }));
    expect(service.sent("customerSales.recordReturn")[0]!.refundMethod).toBeUndefined();
  });

  it("says why when nothing or too much is entered, and sends nothing", async () => {
    open();
    const field = await howMany();
    await record();
    expect(await screen.findByText("Choose what came back")).toBeInTheDocument();
    await userEvent.type(field, "-1");
    await record();
    expect(await screen.findByText("Quantity must be greater than zero")).toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, "5");
    await record();
    expect(await screen.findByText('Of "Oil filter", at most 4 can still come back')).toBeInTheDocument();
    expect(service.calls()).not.toContain("customerSales.recordReturn");
  });

  it("asks which serials came back only when some of them did", async () => {
    options = { document: null, lines: [line({ quantity: 2, lineTotal: 24, netAmount: 24, stock: [stock({ trackingMode: "serial", known: true, serials: ["A1", "A2"] })] })] };
    open(sale({ amount: 24, paidAmount: 24 }));
    const field = await howMany();
    await userEvent.type(field, "1");
    await record();
    expect(await screen.findByText("Choose which units of Oil filter came back")).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("group", { name: /Filter/ })).getByRole("checkbox", { name: "A2" }));
    await record();
    await waitFor(() => expect(service.sent("customerSales.recordReturn")[0]).toMatchObject({ lines: [{ quantity: 1, items: [{ itemId: "ITM-1", serials: ["A2"] }] }] }));
    // Two chosen for one that came back is a slip too.
    await userEvent.type(await howMany(), "1");
    for (const name of ["A1", "A2"]) await userEvent.click(screen.getByRole("checkbox", { name }));
    await record();
    expect(await screen.findByText("Choose which units of Oil filter came back")).toBeInTheDocument();
    expect(service.sent("customerSales.recordReturn")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Everything came back" }));
    expect(screen.queryByRole("group", { name: /Filter/ })).not.toBeInTheDocument();
  });

  it("asks for the lots of each item in a line by themselves, for serials two lines share, and for those kleaf never knew", async () => {
    const lots = (itemId: string, name: string, numbers: string[]) => stock({ itemId, name, trackingMode: "lot", known: true, quantity: 2, lots: numbers.map((lotNumber) => ({ lotNumber, quantity: 2 / numbers.length })) });
    const injector = stock({ itemId: "ITM-5", name: "Injector", quantity: 1, part: true, trackingMode: "serial", known: true, serials: ["S1", "S2"] });
    options = {
      document: null,
      lines: [
        line({ id: "SLI-KIT", name: "Kit", quantity: 2, stock: [lots("ITM-2", "Cream", ["L1", "L2"]), lots("ITM-3", "Soap", ["L1", "L3"]), lots("ITM-4", "Box", ["B1"])] }),
        line({ id: "SLI-LEFT", name: "Injector left", quantity: 1, stock: [injector] }),
        line({ id: "SLI-PHONE", name: "Phone", quantity: 1, stock: [stock({ itemId: "ITM-6", name: "Phone", quantity: 1, trackingMode: "serial" })] }),
      ],
    };
    open();
    await userEvent.type(await howMany(/Kit/), "1");
    expect(screen.queryByRole("group", { name: /Box/ })).not.toBeInTheDocument();
    await userEvent.type(within(screen.getByRole("group", { name: /Cream/ })).getByRole("spinbutton", { name: /L1/ }), "1");
    expect(within(screen.getByRole("group", { name: /Soap/ })).getByRole("spinbutton", { name: /L1/ })).toHaveValue(null);
    await userEvent.type(within(screen.getByRole("group", { name: /Soap/ })).getByRole("spinbutton", { name: /L3/ }), "1");
    // The whole line, and still a choice: the order took both serials for two lines.
    await userEvent.type(await howMany(/Injector left/), "1");
    await userEvent.click(screen.getByRole("checkbox", { name: "S2" }));
    await userEvent.type(await howMany(/Phone/), "1");
    await userEvent.type(screen.getByRole("textbox", { name: /Serial numbers/ }), "IMEI-1");
    await record();
    await waitFor(() =>
      expect(service.sent("customerSales.recordReturn")[0]!.lines).toEqual([
        { id: "SLI-KIT", quantity: 1, items: [{ itemId: "ITM-2", serials: [], lots: [{ lotNumber: "L1", quantity: 1 }] }, { itemId: "ITM-3", serials: [], lots: [{ lotNumber: "L3", quantity: 1 }] }] },
        { id: "SLI-LEFT", quantity: 1, items: [{ itemId: "ITM-5", serials: ["S2"], lots: [] }] },
        { id: "SLI-PHONE", quantity: 1, items: [{ itemId: "ITM-6", serials: ["IMEI-1"], lots: [] }] },
      ]),
    );
  });

  it("does not take one unit twice where two lines of a repair share what it took of a part", async () => {
    const part = (itemId: string, fields: Partial<Line["stock"][number]>) => stock({ itemId, name: "Oil", quantity: 1, part: true, known: true, ...fields });
    const [serials, lots] = [part("ITM-7", { trackingMode: "serial", serials: ["S1", "S2"] }), part("ITM-8", { trackingMode: "lot", lots: [{ lotNumber: "L1", quantity: 1 }, { lotNumber: "L2", quantity: 1 }] })];
    options = { document: null, lines: ["Front", "Rear"].map((name) => line({ id: `SLI-${name}`, name, quantity: 1, stock: [serials, lots] })) };
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Everything came back" }));
    await userEvent.click(screen.getAllByRole("checkbox", { name: "S1" })[0]!);
    expect(screen.getAllByRole("checkbox", { name: "S1" })[1]).toBeDisabled();
    await userEvent.click(screen.getAllByRole("checkbox", { name: "S2" })[1]!);
    for (const field of screen.getAllByRole("spinbutton", { name: /Lot L1/ })) await userEvent.type(field, "1");
    await record();
    expect(await screen.findByText(/Choose which units of (Front|Rear) came back/)).toBeInTheDocument();
    expect(service.calls()).not.toContain("customerSales.recordReturn");
    await userEvent.clear(screen.getAllByRole("spinbutton", { name: /Lot L1/ })[1]!);
    await userEvent.type(screen.getAllByRole("spinbutton", { name: /Lot L2/ })[1]!, "1");
    await record();
    await waitFor(() => expect(service.sent("customerSales.recordReturn")).toHaveLength(1));
  });

  it("issues the credit note of the sale's invoice with it, and says so when that fails and the return stands", async () => {
    options = { ...options, document: { id: "INV-1", number: "INV-00007", kind: "invoice" } };
    refuseCredit = true;
    open();
    await userEvent.type(await howMany(), "1");
    expect(screen.getByRole("checkbox", { name: "Issue a credit note for INV-00007" })).toBeChecked();
    await record();
    await waitFor(() => expect(service.sent("invoices.createCreditNote")).toEqual([expect.objectContaining({ id: "INV-1", returnId: "RET-1" })]));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "The return is recorded, but its credit note was not issued" })));
  });

  it("lists what came back, credits a return that has no credit note yet, and deletes one", async () => {
    options = { document: { id: "INV-1", number: "INV-00007", kind: "invoice" }, lines: [line({ returned: [{ quantity: 4, netAmount: 48, taxAmount: 0, lineTotal: 48, taxes: [] }] })] };
    open(sale({
      returnedAmount: 48, refundedAmount: 48, paidAmount: 0,
      returns: [{
        id: "RET-1", date: "2026-01-05", amount: 48, netAmount: 48, taxAmount: 0, refundAmount: 48, refundMethod: "card", notes: "Wrong size", creditNote: null,
        items: [{ saleItemId: "SLI-FILTER", quantity: 4, lineTotal: 48, netAmount: 48, taxAmount: 0, damaged: true }],
      }],
    }));
    const row = (await screen.findByText(/4 × Oil filter \(Damaged\)/)).closest("tr")!;
    expect(row).toHaveTextContent("Card");
    expect(row).toHaveTextContent("Wrong size");
    expect(screen.getByText("All of this sale came back.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record return" })).not.toBeInTheDocument();
    await userEvent.click(within(row).getByRole("button", { name: "Issue credit note" }));
    await waitFor(() => expect(service.sent("invoices.createCreditNote")).toHaveLength(1));
    await userEvent.click(within(row).getByRole("button", { name: "Delete return" }));
    await holdToConfirm(within(await screen.findByRole("alertdialog")).getByRole("button", { name: /Hold/ }));
    await waitFor(() => expect(service.sent("customerSales.deleteReturn")).toEqual([expect.objectContaining({ id: "SAL-1", expectedVersion: 3, returnId: "RET-1" })]));
  });
});
