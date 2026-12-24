import { describe, expect, it } from "vitest";

import { repairEstimate, type RepairPaper } from "./repair-order-documents";
import type { RepairOrderRecord, VehicleRecord } from "./vehicles-storage";

const VAT = (amount: number) => ({ code: "vat-24", label: { en: "VAT 24%", el: "ΦΠΑ 24%" }, rate: 24, kind: "standard" as const, note: { en: "" }, applyOnTop: false, amount });
const line = (fields: Partial<RepairOrderRecord["items"][number]>) => ({ lineType: "labor", description: null, quantity: 1, unitPrice: 0, discountAmount: 0, notes: null, ...fields }) as RepairOrderRecord["items"][number];

/** 50 of labour, two pads at 10 less 2, and a line with no words: 68 less 6.80 for the whole order, with VAT on top. */
const ORDER = {
  publicId: "ROR-7F3K2M9Q",
  status: "estimate",
  customerId: "CUS-1",
  currency: "EUR",
  openedAt: "2026-12-20",
  mileageAtService: 52000,
  subtotalAmount: 61.2,
  vatAmount: 14.69,
  discountAmount: 6.8,
  totalAmount: 75.89,
  notes: "Ready on Friday.",
  items: [
    line({ description: "Brake service", quantity: 1, unitPrice: 50, lineTotal: 55.8, taxes: [VAT(10.8)] }),
    line({ lineType: "part", inventoryItemId: "ITM-1", description: "Brake pad", quantity: 2, unitPrice: 10, discountAmount: 2, lineTotal: 20.09, taxes: [VAT(3.89)] }),
    line({ lineType: "misc", lineTotal: 0, taxes: [] }),
  ],
} as unknown as RepairOrderRecord;
const PAPER: RepairPaper = {
  order: ORDER,
  vehicle: { make: "Toyota", model: "Corolla", year: 2020, licensePlate: "ABX-1234", vin: "JT1" } as VehicleRecord,
  customer: { fullName: "Eleni Vlachou", email: "eleni@example.com", phone: "+306912345678" } as RepairPaper["customer"],
  language: "en",
  locale: "en-GB",
};
const MADE = { profile: { companyName: "Kleaf Workshop", taxId: "EL094014201", address: "Ermou 1", postalCode: "10563", city: "Athens" }, notice: { nonFiscal: true, text: { en: "NOT A TAX DOCUMENT" } }, today: "2026-12-24" };

describe("a repair order as an estimate", () => {
  it("prints under the order's code as a quote does, with the vehicle, today's date, the notice and a line to sign", () => {
    expect(repairEstimate(PAPER, MADE)).toMatchObject({
      title: "Repair estimate ROR-7F3K2M9Q",
      fileName: "Repair estimate ROR-7F3K2M9Q.pdf",
      notice: "NOT A TAX DOCUMENT",
      facts: [["Issue date", "24/12/2026"]],
      parties: [
        { title: "Issuer", name: "Kleaf Workshop" },
        { title: "Customer", name: "Eleni Vlachou" },
        { title: "Vehicle", name: "2020 Toyota Corolla", details: [["Plate", "ABX-1234"], ["VIN", "JT1"], ["Mileage", "52,000"]] },
      ],
      lines: [
        { name: "Brake service", notes: ["Discount −€5.00 · VAT 24%"], quantity: "1", unitPrice: "€50.00", total: "€55.80" },
        { name: "Brake pad", notes: ["Discount −€3.80 · VAT 24%"], quantity: "2", unitPrice: "€10.00", total: "€20.09" },
        { name: "Repair work", notes: [] },
      ],
      details: [["Accepted, date and signature", expect.stringMatching(/^_+$/)]],
      notes: "Ready on Friday.",
      totals: [["Net subtotal", "€61.20"], ["Discount", "−€8.80"], ["VAT total", "€14.69"]],
      total: ["Total", "€75.89"],
      to: "eleni@example.com",
      subject: "Repair estimate ROR-7F3K2M9Q · Kleaf Workshop",
      body: "Hello Eleni Vlachou,\n\nPlease find attached our repair estimate ROR-7F3K2M9Q for €75.89.\n\nKleaf Workshop",
    });
  });

  it("is worded in the chosen language, a line without words too, and one named by its notes says them once", () => {
    const [labour, , blank] = ORDER.items;
    const sheet = repairEstimate({ ...PAPER, language: "el", customer: null, vehicle: undefined, order: { ...ORDER, items: [labour!, { ...blank!, notes: "Έλεγχος" }, blank!] } }, MADE);
    expect(sheet.title).toBe("Εκτίμηση επισκευής ROR-7F3K2M9Q");
    expect(sheet.total).toEqual(["Σύνολο", "€75.89"]);
    expect(sheet.lines.map(({ name, notes }) => [name, ...notes])).toEqual([["Brake service", "Έκπτωση −€6.80 · ΦΠΑ 24%"], ["Έλεγχος"], ["Εργασία επισκευής"]]);
    expect(sheet.parties.slice(1).map(({ title, name }) => [title, name])).toEqual([["Πελάτης", "Πελάτης λιανικής"], ["Όχημα", "—"]]);
    expect(sheet.body).toBe("Σας επισυνάπτουμε την εκτίμηση επισκευής ROR-7F3K2M9Q ύψους €75.89.\n\nKleaf Workshop");
  });
});
