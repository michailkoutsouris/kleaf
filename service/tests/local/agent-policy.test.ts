// What an agent grant's switches reach (#81): every operation has a place in the policy or is
// refused, nothing destructive is reachable, and with See prices off no money leaves the file
// and none is lost when the agent edits a record. The sample business has records in every module.
import { toSnakeCase } from "drizzle-orm/casing";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { agentSchema, describeArguments, moneyArguments } from "../../src/local/agent-arguments";
import { isHidden, operationPolicy } from "../../src/local/agent-policy";
import { runAgentTool } from "../../src/local/agent-tools";
import { ARGON2_FLOOR } from "../../src/local/envelope";
import { generateSampleBusiness } from "../../src/local/sample-business";
import { createLocalService, type LocalService } from "../../src/local/service";
import { rpcSchemas } from "../../../src/shared/rpc-schemas";
import { AGENT_AREAS } from "../../../src/shared/agent-access";
import { isWriteRpc, rpcEntry, RPC_CATALOGUE, RPC_NAMES } from "../../../src/shared/rpc-catalogue";

const OPERATIONS = [...RPC_NAMES].sort();
const allowed = (kind: "read" | "change") => OPERATIONS.filter((name) => operationPolicy(name)?.kind === kind);

describe("the operations an agent can reach", () => {
  it("refuses a name the catalogue does not list", () => {
    expect(operationPolicy("somethingNew.listEverything")).toBeNull();
  });

  it("never deletes, imports, undoes History, touches settings and grants, or makes a document but as a draft", () => {
    const documents = allowed("change").filter((name) => /delete|remove|import|reverse|avatar|grant|issue|invoice|credit|deliver|fiscal/i.test(name));
    expect(documents).toEqual([
      "invoices.createCustomerSaleInvoice",
      "invoices.createRepairOrderInvoice",
      "invoices.createVehicleRentalInvoice",
      "invoices.createVehicleSaleInvoice",
    ]);
    // Each is one that every agent's call sends as a draft, whatever the agent sent.
    expect(documents.map((name) => rpcEntry(name)!.entry.agentSends)).toEqual(documents.map(() => ({ draft: true })));
    expect(documents.map((name) => operationPolicy(name))).toEqual(["sales", "workshop", "workshop", "workshop"].map((area) => ({ area, kind: "change", moneyOnly: false })));
    expect(allowed("change").filter((name) => /^(settings|businessProfile|agentGrants|notifications)\./.test(name))).toEqual([]);
    expect(allowed("read").filter((name) => /^(agentGrants|files|notifications|pageData|entities)\./.test(name))).toEqual([]);
    // Reading and changing are told apart by the catalogue's own kind.
    expect(allowed("read").filter((name) => isWriteRpc(name))).toEqual([]);
  });

  it("names its areas as the grant stores them", () => {
    expect([...new Set(Object.values(RPC_CATALOGUE).map((module) => module.area).filter(Boolean))].sort()).toEqual([...AGENT_AREAS].sort());
  });
});

describe("See prices", () => {
  it("hides money by name and every number not known to be something else", () => {
    for (const name of ["sellingPrice", "cost_price", "card_sales", "touristTax", "dailyRate", "hourlyRate", "vat", "net", "somethingNew"]) {
      expect([name, isHidden(name, 12.5)]).toEqual([name, true]);
    }
    for (const name of ["quantity", "currentStock", "created_at", "vatRate", "rate", "mileage", "numGuests", "sortOrder", "version"]) {
      expect([name, isHidden(name, 3)]).toEqual([name, false]);
    }
    expect(isHidden("paymentStatus", "paid")).toBe(true);
    expect(isHidden("name", "Bolt M8")).toBe(false);
  });

  it("leaves an operation's money arguments out of what a grant without it is told", () => {
    const schema = rpcSchemas["inventory.upsertInventoryItem"]!;
    expect(Object.keys(describeArguments(schema) as object)).toEqual(expect.arrayContaining(["costPrice?", "sellingPrice?", "name"]));
    expect(JSON.stringify(describeArguments(schema, 0, false))).not.toMatch(/price|cost/i);
    expect(moneyArguments(schema)).toEqual({ own: ["costPrice", "sellingPrice", "wholesalePrice"], inside: ["suppliers"] });
    expect(moneyArguments(rpcSchemas["calendar.upsertCalendarEvent"]!)).toEqual({ own: [], inside: [] });
  });

  it("never offers an agent the arguments only the window sends", () => {
    for (const [op, arg] of [
      ["catalog.upsertCatalogItem", "suppliers"],
      ["inventory.upsertInventoryItem", "suppliers"],
      ["personnel.upsertPersonnel", "bookableServiceOverrides"],
    ] as const) {
      expect(Object.keys(describeArguments(rpcSchemas[op]!) as object)).toContain(`${arg}?`);
      expect(Object.keys(describeArguments(agentSchema(op)) as object)).not.toContain(`${arg}?`);
      expect(moneyArguments(agentSchema(op)).inside).toEqual([]);
    }
  });
});

describe("over the sample business", () => {
  let service: LocalService;
  const tokens = { blind: "", seeing: "" };
  // Through JSON, as the connector sends a result to the agent.
  const tool = (token: string, name: string, operation: string, args: Record<string, unknown> = {}) =>
    runAgentTool(service, { token, tool: name, input: { operation, arguments: args } }).then((out) => JSON.parse(JSON.stringify(out.result ?? null)));

  beforeAll(async () => {
    service = createLocalService({ argon2: ARGON2_FLOOR, agentCallsPerMinute: 100_000 });
    const folder = await mkdtemp(join(tmpdir(), "kleaf-test-"));
    await generateSampleBusiness(service, join(folder, "Sample.kleaf"));
    const grant = async (agentName: string, canSeePrices: boolean) =>
      (
        (await service.dispatch(
          "agentGrants.createGrant",
          { clientMutationId: crypto.randomUUID(), agentName, areas: [...AGENT_AREAS], canChange: true, canSeePrices },
          "desktop",
        )) as { token: string }
      ).token;
    tokens.blind = await grant("Blind", false);
    tokens.seeing = await grant("Seeing", true);
    return async () => {
      await service.lock();
      await rm(folder, { recursive: true, force: true });
    };
  });

  /** The first row of a list read that `wanted` takes, as the agent that sees prices gets it. */
  const firstOf = async (operation: string, wanted: (row: any) => boolean = () => true) => {
    const result = await tool(tokens.seeing, "read_records", operation);
    return (Array.isArray(result) ? result : (Object.values(result).find(Array.isArray) as any[])).find(wanted);
  };

  it("returns only the numbers listed here to an agent that cannot see prices", async () => {
    const item = await firstOf("inventory.listInventoryItems");
    const product = await firstOf("catalog.listCatalogItems");
    const supplier = await firstOf("suppliers.listSuppliers");
    const lead = await firstOf("crm.listLeads");
    const location = await firstOf("locations.listLocations");
    const staff = await firstOf("personnel.listPersonnel");
    const recurring = await firstOf("recurringExpenses.listRecurringExpenses");
    const recurringSale = await firstOf("recurringSales.listRecurringSales");
    const order = await firstOf("repairOrders.listRepairOrders");
    const { events } = await tool(tokens.seeing, "read_records", "calendar.listCalendarPageData");
    // Reads that need more than an id.
    const ARGS: Record<string, Record<string, unknown>> = {
      "calendar.getCalendarEvent": { id: events.find((event: { source: string }) => event.source === "custom").recordId },
      "crm.getLead": { id: lead.id },
      "crm.listActivities": { leadId: lead.id },
      "crm.listDueFollowUps": { onOrBefore: "2027-01-01" },
      "locations.getLocation": { id: location.id },
      "personnel.getPersonnel": { id: staff.id },
      "productBundles.listBundleComponents": { productId: product.id },
      "productComponents.listProductComponents": { productId: product.id },
      "productSuppliers.listProductSuppliers": { productId: product.id },
      "productSuppliers.listSupplierProducts": { supplierId: supplier.id },
      "recurringExpenses.getRecurringExpense": { id: recurring.id },
      "recurringSales.getRecurringSale": { id: recurringSale.id },
      "repairOrders.getRepairOrder": { id: order.id },
      "shifts.listShifts": { from: "2026-01-01", to: "2027-12-31" },
      "staffAvailability.listOverlappingAppointments": { everyone: true, kind: "off", startDate: "2020-01-01", endDate: "2040-12-31", allDay: true },
      "tracking.listLots": { itemId: item.id },
      "tracking.listSerials": { itemId: item.id },
    };
    const ids: Record<string, string> = {};
    const numbers = new Set<string>();
    const unread: string[] = [];
    const walk = (value: unknown, name = "") => {
      if (Array.isArray(value)) value.forEach((inner) => walk(inner, name));
      else if (value && typeof value === "object") Object.entries(value).forEach(([key, inner]) => walk(inner, key));
      else if (typeof value === "number") numbers.add(name);
      // Money as text would pass the number check: there is none.
      else if (typeof value === "string") expect([name, value]).not.toEqual([name, expect.stringMatching(/^-?\d+\.\d{2}$/)]);
    };
    // The lists first: a record is read by the id its list gave.
    const reads = allowed("read")
      .filter((name) => !operationPolicy(name)!.moneyOnly)
      .sort((l, r) => Number(r.includes(".list")) - Number(l.includes(".list")));
    for (const operation of reads) {
      const module = operation.split(".")[0]!;
      const attempts = [ARGS[operation] ?? {}, { id: ids[module] }];
      let result: any;
      for (const args of attempts) {
        result = await tool(tokens.blind, "read_records", operation, args).catch(() => undefined);
        if (result !== undefined) break;
      }
      if (result === undefined) {
        unread.push(operation);
        continue;
      }
      walk(result);
      const rows = Array.isArray(result) ? result : (Object.values(result ?? {}).find(Array.isArray) as any[] | undefined);
      if (!ids[module] && rows?.[0]?.id) ids[module] = String(rows[0].id);
    }

    // Reads this sweep has no arguments for. Their rows come from the same handlers' mappers.
    expect(unread.sort()).toEqual(UNREAD);
    // Reviewed one by one: none is money. A new one fails here until it is.
    expect([...numbers].sort()).toEqual(NUMBERS);
    // The money-only reads are refused outright.
    await expect(tool(tokens.blind, "read_records", "receivables.getAging")).rejects.toMatchObject({ code: "AGENT_NOT_ALLOWED" });
  });

  // Each save that takes prices of its own and has a read by id, with the list its records come from.
  const KEPT: Record<string, string> = {
    "bookings.upsertBooking": "bookings.listBookings",
    "catalog.upsertCatalogItem": "catalog.listCatalogItems",
    "crm.upsertLead": "crm.listLeads",
    "customers.upsertCustomer": "customers.listCustomers",
    "inventory.upsertInventoryItem": "inventory.listInventoryItems",
    "personnel.upsertPersonnel": "personnel.listPersonnel",
    "recurringExpenses.upsertRecurringExpense": "recurringExpenses.listRecurringExpenses",
    "rentalAgreements.upsertRentalAgreement": "rentalAgreements.listRentalAgreements",
    "serviceAppointments.upsertServiceAppointment": "serviceAppointments.listServiceAppointments",
    "suppliers.upsertSupplier": "suppliers.listSuppliers",
    "vehicleSalesListings.upsertVehicleSalesListing": "vehicleSalesListings.listVehicleSalesListings",
  };
  const getterOf = (operation: string) => `${operation.split(".")[0]}.${rpcEntry(operation)?.entry.getter}`;
  const priced = allowed("change").filter((name) => {
    const money = moneyArguments(agentSchema(name));
    return !operationPolicy(name)!.moneyOnly && !rpcEntry(name)?.entry.action && money.own.length + money.inside.length > 0;
  });
  const keepable = (name: string) => !moneyArguments(agentSchema(name)).inside.length && Boolean(rpcEntry(name)?.entry.getter);

  it("has a kept save for exactly the ones listed", () => {
    expect(priced.filter(keepable)).toEqual(Object.keys(KEPT));
  });

  it.each(Object.entries(KEPT))("keeps a record's prices when an agent that cannot see them saves it with %s", async (operation, list) => {
    // A sold listing's vehicle has left the stock, so the listing cannot be saved again.
    const { id } = await firstOf(list, (row) => row.listingStatus !== "sold");
    const get = (token: string) => tool(token, "read_records", getterOf(operation), { id });
    /** What an agent read, as far as the save takes it back. */
    const resend = (record: Record<string, unknown>, seesPrices: boolean) => {
      const takes = Object.keys(describeArguments(agentSchema(operation), 0, seesPrices) as object).map((name) => name.replace(/\?$/, ""));
      // The version goes back with the record: the save maps it to the expectedVersion it checks.
      return { ...Object.fromEntries(Object.entries(record).filter(([name, value]) => takes.includes(name) && value != null)), version: record.version };
    };
    const own = moneyArguments(agentSchema(operation)).own;
    const price = (record: Record<string, unknown>, name: string) => record[name] ?? record[toSnakeCase(name)];
    // The sample's customers, suppliers and staff have no credit limit / pay: give this one a price to lose.
    if (own.includes("creditLimit")) {
      await tool(tokens.seeing, "change_records", operation, { ...resend(await get(tokens.seeing), true), id, creditLimit: 500 });
    }
    if (own.includes("hourlyRate")) {
      await tool(tokens.seeing, "change_records", operation, { ...resend(await get(tokens.seeing), true), id, hourlyRate: 25 });
    }
    const before = await get(tokens.seeing);
    expect(own.filter((name) => price(before, name) != null).length).toBeGreaterThan(0);

    await tool(tokens.blind, "change_records", operation, { ...resend(await get(tokens.blind), false), id });

    const after = await tool(tokens.seeing, "read_records", getterOf(operation), { id });
    expect(Object.fromEntries(own.map((name) => [name, price(after, name)]))).toEqual(
      Object.fromEntries(own.map((name) => [name, price(before, name)])),
    );
    expect(after.version).toBeGreaterThan(before.version);
  });

  it.each(priced.filter((name) => !keepable(name)).map((name) => [name]))(
    "refuses an edit with %s from an agent that cannot see prices",
    async (operation) => {
      await expect(tool(tokens.blind, "change_records", operation, { id: "X-1" })).rejects.toMatchObject({
        code: "AGENT_NOT_ALLOWED",
        message: expect.stringContaining("would lose its prices"),
      });
    },
  );

  it("lets a blind agent run action RPCs without seeing prices and keeps an inventory item's suppliers on edit", async () => {
    const item = await firstOf("inventory.listInventoryItems", (row) => row.trackingMode == null);
    const movement = await tool(tokens.blind, "change_records", "inventory.createStockMovement", {
      itemId: item.id,
      movementType: "in",
      quantity: 1,
    });
    expect(movement.id).toMatch(/^MOV-/);

    const items = (await tool(tokens.seeing, "read_records", "inventory.listInventoryItems")) as Array<{ id: string }>;
    let linked: any;
    for (const candidate of items) {
      const full = await tool(tokens.seeing, "read_records", "inventory.getInventoryItem", { id: candidate.id });
      if (Array.isArray(full?.suppliers) && full.suppliers.length > 0) {
        linked = full;
        break;
      }
    }
    expect(linked?.suppliers?.length).toBeGreaterThan(0);
    const blindItem = await tool(tokens.blind, "read_records", "inventory.getInventoryItem", { id: linked.id });
    const edit = { operation: "inventory.upsertInventoryItem", id: linked.id, version: blindItem.version, set: { description: "Edited by blind agent" } };
    await runAgentTool(service, { token: tokens.blind, tool: "update_record", input: edit });
    const afterItem = await tool(tokens.seeing, "read_records", "inventory.getInventoryItem", { id: linked.id });
    expect(afterItem.suppliers).toEqual(linked.suppliers);
    expect(afterItem.version).toBeGreaterThan(linked.version);

    const rental = await firstOf(
      "rentalAgreements.listRentalAgreements",
      (row) => row.agreementStatus === "active" || row.agreementStatus === "reserved",
    );
    expect(rental).toBeTruthy();
    const invoice = await tool(tokens.blind, "change_records", "invoices.createVehicleRentalInvoice", {
      id: rental.id,
      expectedVersion: rental.version,
      actualReturnAt: rental.expectedReturnAt,
    });
    // The document is the person's to issue: an agent's is a draft, whatever it sends.
    expect(invoice).toMatchObject({ documentNumber: null });
    await expect(tool(tokens.seeing, "change_records", "invoices.createVehicleRentalInvoice", { id: rental.id, draft: false })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      details: { fields: [{ field: "draft", problem: expect.stringContaining("the person does the rest") }] },
    });
  });
});

const UNREAD = ["reports.getFilterOptions", "serviceAppointments.getAvailableSlots", "tracking.lookupSerial"];
// prettier-ignore
const NUMBERS = [
  "appointmentDurationMinutes", "breakMinutes", "bufferMinutes", "componentCount", "countedQuantity", "currentStock", "customEvents",
  "discountPercent", "durationMinutes", "duration_minutes", "expectedQuantity", "hours", "interval", "itemCount", "mileage",
  "mileage_at_service", "min", "minimumStock", "modulus", "numGuests", "numNights", "num_guests", "num_nights", "openOrderCount",
  "operationEvents", "postedCount", "productCount", "quantity", "quantityOrdered", "quantityReceived", "rate", "reorderQuantity",
  "returnMileage", "return_mileage", "sequenceNumber", "sequence_number", "slotMinutes", "sortOrder", "stock", "stockAfter",
  "stockBefore", "supplierCount", "upcomingEvents", "varianceQuantity", "vatRate", "version", "warning", "weights", "year",
];
