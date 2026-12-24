import { describe, expect, it } from "vitest";

import { setLanguage } from "@/lib/i18n";
import { describeRecordSource, recordNote, stockMovementSource } from "@/lib/record-source";

describe("record sources", () => {
  it("words a sale's or an order's source, and nothing for a record entered by hand", () => {
    expect(describeRecordSource({ sourceType: "quote", sourceId: "QUO-1" })).toBe("From quote QUO-1");
    expect(describeRecordSource({ sourceType: "repair_order", sourceId: "ROR-1" })).toBe("Repair order ROR-1");
    expect(describeRecordSource({ sourceType: "rental_agreement", sourceId: "RNT-1" })).toBe("Rental RNT-1");
    expect(describeRecordSource({ sourceType: "vehicle_sales_listing", sourceId: "VSL-1" })).toBe("Vehicle sale VSL-1");
    expect(describeRecordSource({ sourceType: "auto_replenishment" })).toBe("Auto-replenishment draft");
    expect(describeRecordSource({})).toBeUndefined();
    expect(describeRecordSource({ sourceType: "transfer", sourceId: "MOV-1" })).toBeUndefined();
  });

  it("shows the owner's own note before the source", () => {
    expect(recordNote({ notes: "  Paid in two parts ", sourceType: "quote", sourceId: "QUO-1" })).toBe("Paid in two parts");
    expect(recordNote({ notes: " ", sourceType: "quote", sourceId: "QUO-1" })).toBe("From quote QUO-1");
    expect(recordNote({ notes: null })).toBeUndefined();
  });

  it("words in the window's language", () => {
    setLanguage("el");
    expect(describeRecordSource({ sourceType: "quote", sourceId: "QUO-1" })).toBe("Από την προσφορά QUO-1");
  });

  it("tells a stock movement's source: a sale and its reversal, an item's initial stock and an import", () => {
    const words = (movement: Parameters<typeof stockMovementSource>[0]) => describeRecordSource(stockMovementSource(movement));
    expect(words({ referenceType: "customer_sale", referenceId: "SAL-1", movementType: "sale", direction: "out" })).toBe("Customer sale");
    expect(words({ referenceType: "customer_sale", referenceId: "SAL-1", movementType: "sale", direction: "in" })).toBe("Customer sale reversal");
    expect(words({ referenceType: "customer_sale", referenceId: "SAL-1", movementType: "return", direction: "in" })).toBe("Return from a customer");
    expect(words({ referenceType: "repair_order", referenceId: "ROR-1", movementType: "damaged", direction: "out" })).toBe("Return from a customer");
    expect(words({ referenceType: "manual", movementType: "initial", direction: "in" })).toBe("Initial stock");
    expect(words({ referenceType: "import", referenceId: "cmid", movementType: "initial", direction: "in" })).toBe("Opening stock");
    expect(words({ referenceType: "repair_order", referenceId: "ROR-1", movementType: "out", direction: "out" })).toBe("Repair order ROR-1");
    expect(words({ referenceType: "purchase_order", referenceId: "POR-1", movementType: "in", direction: "in" })).toBe("Purchase order receipt");
    expect(words({ referenceType: "reversal", referenceId: "ACT-1", movementType: "adjustment", direction: "in" })).toBe("History reversal");
    expect(words({ referenceType: "manual", movementType: "adjustment", direction: "in" })).toBeUndefined();
  });
});
