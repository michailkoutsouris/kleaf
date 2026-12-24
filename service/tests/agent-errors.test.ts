// The ways out of the service's refusals (src/local/agent-errors.ts) are found by the words the
// service writes: a refusal reworded without its way out would leave the agent with the general one.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { agentFailure, LISTED_IN, WAYS_OUT } from "../src/local/agent-errors";
import { operationPolicy } from "../src/local/agent-policy";
import { missingRecord } from "../src/local/agent-calls";
import { recordNotFound } from "../src/local/entity-store";
import { ENTITY_TYPES } from "../../src/shared/entity-types";
import { rpcEntry } from "../../src/shared/rpc-catalogue";
import { HttpError } from "../src/lib/rpc-error";

const source = ["routes", "local", "lib"]
  .flatMap((folder) => readdirSync(join(__dirname, "../src", folder)).map((file) => join(__dirname, "../src", folder, file)))
  .filter((file) => file.endsWith(".ts") && !file.includes("agent-"))
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

describe("the ways out of a refusal", () => {
  it.each(Object.keys(WAYS_OUT))("is of a refusal the service still gives: %s", (words) => {
    expect(source).toContain(words);
  });

  it("name operations an agent may use, with the module and function they have", () => {
    const named = Object.values(WAYS_OUT).flatMap(({ next }) => next.match(/\b[a-z][A-Za-z]+\.[a-z][A-Za-z]+\b/g) ?? []);
    expect(named.length).toBeGreaterThan(20);
    expect(named.filter((name) => !rpcEntry(name) || rpcEntry(name)!.entry.agent === false)).toEqual([]);
  });

  it("is found by the words before the values are put in, and says by its code what went wrong", () => {
    const { error } = agentFailure(new HttpError(409, 'Insufficient stock for "{{item}}"', { item: "Bolt M8" }), { operation: "inventory.createStockMovement" });
    expect(error).toMatchObject({ code: "BUSINESS_RULE", message: 'Insufficient stock for "Bolt M8"', retry: "after_fixing", next: expect.stringContaining("purchaseOrders.receivePurchaseOrder") });
    expect(agentFailure(new HttpError(404, "Catalog item {{item}} is not available", { item: "ITM-1" })).error).toMatchObject({ code: "RECORD_NOT_FOUND", next: expect.stringContaining("search_catalog") });
    expect(agentFailure(new HttpError(400, "Location is required")).error.code).toBe("VALIDATION_ERROR");
    // One with no way out of its own is still explained.
    expect(agentFailure(new HttpError(409, "Nested bundles are not supported yet")).error).toMatchObject({ code: "BUSINESS_RULE", reason: expect.any(String), next: expect.any(String) });
  });
});

describe("a record that is not there", () => {
  it("is looked for where its kind is listed", () => {
    expect(Object.values(LISTED_IN).filter((name) => operationPolicy(name)?.kind !== "read")).toEqual([]);
    const unlogged = ["Report", "Template", "Order line"];
    expect(Object.keys(LISTED_IN).filter((kind) => !unlogged.includes(kind) && !Object.values(ENTITY_TYPES).some(({ label }) => label === kind))).toEqual([]);

    const next = (error: unknown, operation: string) => agentFailure(error, { operation }).error.next;
    expect(next(recordNotFound("location"), "personnel.upsertPersonnel")).toContain("locations.listLocations");
    expect(next(recordNotFound("customer"), "quotes.upsertQuote")).toContain("find_records");
    expect(next(missingRecord("rentalAgreements.getRentalAgreement", "RNT-1"), "rentalAgreements.getRentalAgreement")).toContain("rentalAgreements.listRentalAgreements");
    expect(next(missingRecord("customers.upsertCustomer", "CUS-1"), "customers.upsertCustomer")).toContain("find_records");
    expect(next(missingRecord("customerSales.upsertCustomerSale", "SAL-1"), "customerSales.upsertCustomerSale")).toContain("customerSales.listCustomerSales");
    // A row of the calendar has an id of its own, which no operation takes.
    expect(next(missingRecord("calendar.getCalendarEvent", "custom:CAL-1"), "calendar.getCalendarEvent")).toBe("Send the row's recordId instead.");
  });
});
