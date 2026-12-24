// What makes kleaf workable for an agent: it finds, narrows and pages records, tries a change
// before making it, changes some fields of a record without losing the others, and is never left
// guessing: an argument that does nothing is refused, and what was left out of an answer is said.
// The sample business has records in every module.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { agentSchema, shapeOf } from "../../src/local/agent-arguments";
import { agentFailure } from "../../src/local/agent-errors";
import { OPERATION_WORDS } from "../../src/local/agent-operations";
import { ANSWER_MAX } from "../../src/local/agent-records";
import { runAgentTool } from "../../src/local/agent-tools";
import { ARGON2_FLOOR } from "../../src/local/envelope";
import { generateSampleBusiness } from "../../src/local/sample-business";
import { createLocalService, type LocalService } from "../../src/local/service";
import { AGENT_AREAS } from "../../../src/shared/agent-access";
import { rpcEntry, RPC_NAMES } from "../../../src/shared/rpc-catalogue";

let service: LocalService;
const tokens = { blind: "", seeing: "", stock: "" };
const NOW = new Date("2026-12-24T10:00:00Z");

beforeAll(async () => {
  service = createLocalService({ argon2: ARGON2_FLOOR, agentCallsPerMinute: 1_000_000, now: () => NOW });
  const folder = await mkdtemp(join(tmpdir(), "kleaf-test-"));
  await generateSampleBusiness(service, join(folder, "Sample.kleaf"));
  const grant = async (agentName: string, switches: Record<string, unknown>) =>
    ((await service.dispatch("agentGrants.createGrant", { clientMutationId: crypto.randomUUID(), agentName, ...switches }, "desktop")) as { token: string }).token;
  tokens.blind = await grant("Blind", { areas: [...AGENT_AREAS], canChange: true, canSeePrices: false });
  tokens.seeing = await grant("Seeing", { areas: [...AGENT_AREAS], canChange: true, canSeePrices: true });
  tokens.stock = await grant("Stock", { areas: ["stock"] });
  return async () => {
    await service.lock();
    await rm(folder, { recursive: true, force: true });
  };
});

// Through JSON, as the connector sends a result to the agent.
const run = (tool: string, input: Record<string, unknown> = {}, token = tokens.seeing): Promise<any> =>
  runAgentTool(service, { token, tool, input }).then((out) => JSON.parse(JSON.stringify(out)));
const read = (operation: string, args: Record<string, unknown> = {}, list: Record<string, unknown> = {}, token?: string) =>
  run("read_records", { operation, arguments: args, ...list }, token);
const change = (operation: string, args: Record<string, unknown>, more: Record<string, unknown> = {}) => run("change_records", { operation, arguments: args, ...more });
/** The refusal of a call, as the agent is told it. */
const refusal = async (tool: string, input: Record<string, unknown>, token?: string) =>
  run(tool, input, token).then(
    (answer) => expect.unreachable(`went through: ${JSON.stringify(answer).slice(0, 200)}`),
    (error) => agentFailure(error, { tool, operation: input.operation as string, id: input.id as string }).error as any,
  );

describe("changing some fields of a record", () => {
  const saves = RPC_NAMES.filter((name) => {
    const entry = rpcEntry(name)!.entry as { getter?: string; action?: true; agent?: false };
    return entry.getter && !entry.action && entry.agent !== false;
  });
  /** The list a save's records are in. */
  const listOf = (save: string) => {
    const module = save.split(".")[0]!;
    const getter = rpcEntry(save)!.entry.getter!;
    if (getter.startsWith("list")) return `${module}.${getter}`;
    return RPC_NAMES.find((name) => name.startsWith(`${module}.list${save.split("upsert")[1] ?? "Reports"}`))!;
  };
  type Stored = { id: string; version: number } & Record<string, any>;
  const rowsOf = async (save: string) => {
    if (save === "calendar.upsertCalendarEvent") {
      // The calendar shows an event as it falls in a period; the event itself is read by its id.
      const { events } = (await read("calendar.listCalendarPageData", {}, { where: { source: "custom" } })).result;
      const ids = [...new Set((events as Array<{ recordId: string }>).map(({ recordId }) => recordId))];
      return Promise.all(ids.map(async (id) => (await read("calendar.getCalendarEvent", { id })).result as Stored));
    }
    const rows: Stored[] = [];
    for (let offset: number | undefined = 0; offset !== undefined; ) {
      const page: any = await read(listOf(save), {}, { offset, fields: ["version"] });
      rows.push(...((Array.isArray(page.result) ? page.result : page.result.items) as typeof rows));
      offset = page.nextOffset;
    }
    return rows;
  };

  const storedOf = async (save: string, row: Stored): Promise<Stored> => {
    if (save === "calendar.upsertCalendarEvent") return row;
    const { result } = await run("read_records", { operation: listOf(save), query: row.id });
    return (result.items ?? result)[0];
  };

  it("covers every save that replaces a whole record", () => {
    expect(saves.length).toBeGreaterThan(18);
  });

  // Each record of the sample is saved with one field set to what it already holds: whatever else
  // comes out different is a field an agent's edit would have changed behind the person's back.
  it.each(saves)("keeps every other field with %s, prices the agent cannot see included", async (operation) => {
    const refused: string[] = [];
    const rows = await rowsOf(operation);
    for (const row of rows) {
      const { id, version } = row;
      const stored = await storedOf(operation, row);
      const field = Object.keys(shapeOf(agentSchema(operation))!).find((name) => name !== "id" && typeof stored[name] === "string")!;
      for (const token of [tokens.seeing, tokens.blind]) {
        const answer = await run("update_record", { operation, id, version, set: { [field]: stored[field] ?? null }, check: true }, token).catch((error) => error);
        if (answer instanceof Error) {
          const { code, message } = agentFailure(answer).error;
          // Closed records (an invoiced repair, a sold vehicle) refuse every edit, and price lists need See prices.
          if (code === "AGENT_NOT_ALLOWED" && rpcEntry(operation)!.entry.money) continue;
          expect([operation, id, code, message]).toEqual([operation, id, "BUSINESS_RULE", expect.stringMatching(/^(This record is closed|Only dealer-stock vehicles)/)]);
          refused.push(message);
          continue;
        }
        expect([operation, id, answer.changed, answer.saved]).toEqual([operation, id, {}, false]);
        // The answer is the record, so an agent sees what it saved and has the version for its next edit.
        if (token === tokens.seeing) {
          const saved = Object.keys(shapeOf(agentSchema(operation))!).filter((name) => name in stored && !(name in answer.result));
          expect([operation, saved, answer.result.id]).toEqual([operation, [], id]);
        }
      }
    }
    // Most of a kind's records can be edited, or the check above checked nothing.
    if (rows.length) expect([operation, refused.length < rows.length * 2, [...new Set(refused)]]).toEqual([operation, true, [...new Set(refused)]]);
  });

  it.each(saves)("adds nothing with %s under a version of a record that is not there", async (operation) => {
    const args = { ...OPERATION_WORDS[operation]!.example, id: "XXX-NOTTHERE", expectedVersion: 3, readOnly: "only a read has this" };
    expect(["RECORD_NOT_FOUND", "BUSINESS_RULE"]).toContain((await refusal("change_records", { operation, arguments: args })).code);
  });

  // A null either empties its field or is refused with the field's name: never quietly kept, and never a value nobody gave.
  it.each(saves)("empties a field given as null with %s, or says that it cannot be empty", async (operation) => {
    const silent: string[] = [];
    for (const row of (await rowsOf(operation)).slice(0, 12)) {
      const { id, version } = row;
      const stored = await storedOf(operation, row);
      const filled = Object.keys(shapeOf(agentSchema(operation))!).filter((name) => name !== "id" && stored[name] != null && stored[name] !== "" && stored[name].length !== 0);
      for (const name of filled) {
        const answer = await run("update_record", { operation, id, version, set: { [name]: null }, check: true }).catch((error) => error);
        if (answer instanceof Error) {
          expect(["VALIDATION_ERROR", "BUSINESS_RULE", "RECORD_NOT_FOUND"]).toContain(agentFailure(answer).error.code);
        } else if (answer.changed[name] === undefined || (answer.result[name] ?? "").length !== 0) {
          silent.push(`${name} of ${id}: ${JSON.stringify(answer.changed)}`);
        }
      }
    }
    expect(silent).toEqual([]);
  });

  it("saves the fields named, says what they were, and leaves the rest", async () => {
    const [customer] = (await read("customers.listCustomers", {}, { limit: 1 })).result;
    const before = (await read("customers.getCustomer", { id: customer.id })).result;

    const { saved, changed, result } = await run("update_record", {
      operation: "customers.upsertCustomer", id: customer.id, version: before.version, set: { notes: "Prefers mornings", creditLimit: 750 },
    });

    expect(saved).toBe(true);
    expect(changed).toEqual({ notes: { from: before.notes, to: "Prefers mornings" }, creditLimit: { from: before.creditLimit ?? null, to: 750 } });
    const after = (await read("customers.getCustomer", { id: customer.id })).result;
    expect(after).toEqual({ ...before, notes: "Prefers mornings", creditLimit: 750, version: result.version, updatedAt: after.updatedAt });
    // An agent without See prices edits the same record, and the credit limit it cannot see stays.
    const blind = await run("update_record", { operation: "customers.upsertCustomer", id: customer.id, version: result.version, set: { notes: null } }, tokens.blind);
    expect(blind.changed).toEqual({ notes: { from: "Prefers mornings", to: null } });
    expect(JSON.stringify(blind)).not.toMatch(/\b750\b|creditLimit/);
    expect((await read("customers.getCustomer", { id: customer.id })).result).toMatchObject({ notes: null, creditLimit: 750 });
  });

  it("refuses what would not do what the agent means, and says why", async () => {
    const quote = (await read("quotes.listQuotes", {}, { where: { status: "draft" }, limit: 1 })).result[0];
    const on = { operation: "quotes.upsertQuote", id: quote.id, version: quote.version };

    expect(await refusal("update_record", { ...on, set: { total: 5 } })).toMatchObject({ code: "VALIDATION_ERROR", details: { fields: [{ field: "total", problem: expect.stringContaining("works it out") }] } });
    expect(await refusal("update_record", { ...on, set: { note: "x" } })).toMatchObject({ details: { fields: [{ field: "note", problem: expect.stringContaining("Did you mean notes?") }], arguments: { "notes?": "string" } } });
    expect(await refusal("update_record", { ...on, set: { version: 9 } })).toMatchObject({ details: { fields: [{ field: "set.version" }] } });
    expect(await refusal("update_record", { ...on, set: {} })).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(await refusal("update_record", { ...on, set: { items: [{ catalogItemId: "PSV-1", quantity: 1, unitPrice: 5 }] } }, tokens.blind)).toMatchObject({ code: "AGENT_NOT_ALLOWED", next: expect.stringContaining("See prices") });
    expect(await refusal("update_record", { ...on, version: quote.version + 5, set: { notes: "x" } })).toMatchObject({
      code: "VERSION_CONFLICT", retry: "after_fixing", next: expect.stringMatching(new RegExp(`Read ${quote.id} again with read_records \\(quotes\\.getQuote\\).*version ${quote.version}`)),
    });
    expect(await refusal("update_record", { ...on, id: "QUO-NOTTHERE", set: { notes: "x" } })).toMatchObject({ code: "RECORD_NOT_FOUND", next: expect.stringContaining("find_records") });
    expect(await refusal("update_record", { ...on, operation: "quotes.updateQuoteStatus", set: { status: "sent" } })).toMatchObject({
      details: { fields: [{ field: "operation", problem: expect.stringContaining("change_records"), allowed: expect.arrayContaining(["quotes.upsertQuote"]) }] },
    });
  });
});

describe("changing records", () => {
  it("shows with check what would happen, as it then happens, and saves nothing by it", async () => {
    const history = async () => (await read("activity.list", {}, { limit: 1 })).result.entries[0].id;
    const last = await history();
    const args = { fullName: "Checked First", country: "GR", phone: "210 000 1111" };

    const tried = await change("customers.upsertCustomer", args, { check: true });
    expect(tried).toMatchObject({
      saved: false,
      notes: [expect.stringContaining("nothing was saved"), 'Kept in kleaf\'s own form: phone is "+302100001111" (you sent "210 000 1111").'],
      result: { fullName: "Checked First" },
    });
    expect(await history()).toBe(last);
    expect((await read("customers.listCustomers", {}, { query: "Checked First" })).total).toBe(0);

    const made = await change("customers.upsertCustomer", args);
    expect(made.saved).toBe(true);
    const own = { id: 0, createdAt: 0, updatedAt: 0, customerSince: 0 };
    expect({ ...made.result, ...own }).toEqual({ ...tried.result, ...own });
  });

  it("gives one list of an answer by its name, whole or by its rows' fields, paged and narrowed as any list", async () => {
    const page = (list: Record<string, unknown>) => read("calendar.listCalendarPageData", { from: "2026-12-01", to: "2026-12-31" }, list);
    const whole = await page({ fields: ["events"], limit: 1 });
    expect(Object.keys(whole.result)).toEqual(["events"]);
    expect(whole).toMatchObject({ result: { events: [{ recordId: expect.any(String) }] }, truncated: true, nextOffset: 1, total: { events: expect.any(Number) } });
    const titles = await page({ fields: ["events.title"], limit: 1, offset: 1 });
    expect(titles.result.events.map((event: object) => Object.keys(event))).toEqual([["id", "title"]]);
    expect((await page({ fields: ["events"], where: { title: "No such title" } })).result.events).toEqual([]);
    const wrong = async (field: string) => (await refusal("read_records", { operation: "calendar.listCalendarPageData", arguments: { from: "2026-12-01", to: "2026-12-31" }, fields: [field] })).details.fields[0];
    expect(await wrong("events.titel")).toMatchObject({ field: "fields.events.titel", problem: expect.stringContaining("Did you mean title?") });
    expect(await wrong("evnts")).toMatchObject({ field: "fields.evnts", problem: expect.stringContaining("Did you mean events?"), allowed: expect.arrayContaining(["events", "title"]) });
  });

  it("saves the same call once when it is sent again with its retryKey", async () => {
    const add = (fullName: string) => change("customers.upsertCustomer", { fullName, country: "GR" }, { retryKey: "add-1" });
    const first = await add("Sent Twice");
    expect((await add("Sent Twice")).result.id).toBe(first.result.id);
    expect((await read("customers.listCustomers", {}, { query: "Sent Twice" })).total).toBe(1);
    expect(await refusal("change_records", { operation: "customers.upsertCustomer", arguments: { fullName: "Another", country: "GR" }, retryKey: "add-1" })).toMatchObject({
      code: "IDEMPOTENCY_KEY_REUSED", next: expect.stringContaining("new retryKey"),
    });
  });

  it("refuses an edit that would empty a field by leaving it out, and takes null as meaning it", async () => {
    const { result } = await change("suppliers.upsertSupplier", { name: "Whole Record", email: "whole@example.com", phone: "+302100001112", country: "GR" });
    const edit = { id: result.id, version: result.version, name: "Whole Record", country: "GR", phone: "+302100001112" };
    const refused = await refusal("change_records", { operation: "suppliers.upsertSupplier", arguments: edit });
    expect(refused).toMatchObject({ code: "VALIDATION_ERROR", details: { fields: [{ field: "email", problem: expect.stringMatching(/clear it.*update_record/) }] } });
    expect((await read("suppliers.getSupplier", { id: result.id })).result).toMatchObject({ email: "whole@example.com", version: result.version });

    const { changed } = await change("suppliers.upsertSupplier", { ...edit, email: null });
    expect(changed).toEqual({ email: { from: "whole@example.com", to: null } });
  });

  it("refuses an argument the operation does not have, at any depth", async () => {
    const [item] = (await read("catalog.listCatalogItems", {}, { limit: 1 })).result;
    const [customer] = (await read("customers.listCustomers", {}, { limit: 1 })).result;
    const refused = await refusal("change_records", {
      operation: "quotes.upsertQuote", arguments: { customerId: customer.id, items: [{ catalogItemId: item.id, qty: 3 }], dueDate: "2027-01-01" },
    });
    expect(refused.details.fields.map(({ field }: { field: string }) => field)).toEqual(["items[0].qty", "dueDate"]);
    expect(refused.details.fields[0].problem).toContain("quantity");
    // Every argument that has a wrong value is named, with what it may be.
    expect(await refusal("change_records", { operation: "crm.upsertLead", arguments: { title: "Lead", source: "carrier pigeon" } })).toMatchObject({
      details: { fields: [{ field: "source", problem: 'cannot be "carrier pigeon"', allowed: expect.arrayContaining(["phone", "website"]) }] },
    });
    // A value of the wrong kind is said once, in the words of the arguments.
    expect(await refusal("change_records", { operation: "bookings.upsertBooking", arguments: { guestName: "Anna", checkInDate: "28/12/2026", checkOutDate: "2026-12-31", numGuests: "2" } })).toMatchObject({
      details: { fields: [{ field: "checkInDate", problem: "must be a real date written YYYY-MM-DD" }, { field: "numGuests", problem: "must be a number, not a string" }] },
    });
    // A date that is well written and wrong beside another one keeps the reason it is wrong for.
    const [vehicle] = (await read("vehicles.listVehicles", {}, { where: { ownership: "rental_fleet" }, limit: 1 })).result;
    expect(await refusal("change_records", { operation: "rentalAgreements.upsertRentalAgreement", arguments: { vehicleId: vehicle.id, customerId: customer.id, pickupAt: "2027-01-05", expectedReturnAt: "2027-01-02", dailyRate: 40 } })).toMatchObject({
      code: "VALIDATION_ERROR", details: { fields: [{ field: "expectedReturnAt", problem: expect.not.stringContaining("must be a real date") }] },
    });
    expect(await refusal("change_records", { operation: "crm.upsertLead", arguments: {} })).toMatchObject({ details: { fields: [{ field: "title", problem: expect.stringMatching(/required/i) }] } });
  });

  it("names the operation that reaches a status a plain change does not", async () => {
    const quote = (await read("quotes.listQuotes", {}, { where: { status: "draft" }, limit: 1 })).result[0];
    expect(await refusal("change_records", { operation: "quotes.updateQuoteStatus", arguments: { id: quote.id, status: "accepted", expectedVersion: quote.version } })).toMatchObject({
      code: "STATUS_CHANGE_REFUSED", retry: "after_fixing", next: "Run quotes.convertToSale with change_records instead.", details: { from: "draft", to: "accepted" },
    });
    const order = (await read("purchaseOrders.listPurchaseOrders", {}, { where: { kind: "order", status: "draft" }, limit: 1 })).result[0];
    expect(await refusal("change_records", { operation: "purchaseOrders.updatePurchaseOrderStatus", arguments: { id: order.id, status: "closed", expectedVersion: order.version } })).toMatchObject({
      code: "STATUS_CHANGE_REFUSED", next: expect.stringContaining("the status may become: "),
    });
  });

  it("takes a moment as a date and time in the business's time zone", async () => {
    const { result } = await change("checkInLog.addEntry", { vehiclePlate: "ABC-1234", entryType: "wash", checkedInAt: "2026-12-24T09:30" });
    expect(result.checkedInAt).toBe("2026-12-24T09:30:00"); // read back as it was written
    const { result: visit } = await change("calendar.upsertCalendarEvent", { title: "Accountant", startAt: "2026-12-29T10:00", endAt: "2026-12-29T11:00" });
    expect(visit).toMatchObject({ startAt: "2026-12-29T10:00:00", endAt: "2026-12-29T11:00:00" });
    const shown = await read("calendar.listCalendarPageData", { from: "2026-12-29", to: "2026-12-29" }, { where: { recordId: visit.id } });
    expect(shown.result.events).toMatchObject([{ start: "2026-12-29T10:00:00" }]);
    // Sent back as it was read, it stays where it was.
    const back = await change("calendar.upsertCalendarEvent", { ...visit, title: "Accountant, second visit" });
    expect(back.changed).toEqual({ title: { from: "Accountant", to: "Accountant, second visit" } });
    expect(await refusal("change_records", { operation: "checkInLog.addEntry", arguments: { vehiclePlate: "ABC-1234", entryType: "wash", checkedInAt: "this morning" } })).toMatchObject({
      details: { fields: [{ field: "checkedInAt", problem: expect.stringContaining("date and time") }] },
    });
  });
});

describe("reading records", () => {
  it("narrows, sorts and pages a list, and says how much there was", async () => {
    const all = await read("customerSales.listCustomerSales", {}, { fields: ["date", "amount", "paymentStatus"] });
    expect(all.total).toBeGreaterThan(20);
    expect(all.truncated).toBe(false);

    const first = await read("customerSales.listCustomerSales", {}, { sort: "-amount", limit: 5, fields: ["amount"] });
    expect(first).toMatchObject({ total: all.total, truncated: true, nextOffset: 5, notes: [`rows 1 to 5 of ${all.total}. Send offset 5 for the next ones, or narrow the search.`] });
    const second = await read("customerSales.listCustomerSales", {}, { sort: "-amount", limit: 5, offset: 5, fields: ["amount"] });
    const amounts = [...first.result, ...second.result].map((row: { amount: number }) => row.amount);
    expect(amounts).toEqual(all.result.map((row: { amount: number }) => row.amount).sort((l: number, r: number) => r - l).slice(0, 10));
    expect(Object.keys(first.result[0])).toEqual(["id", "amount"]);

    const days = all.result.map((row: { date: string }) => row.date).sort();
    const [from, to] = [days[3], days[10]];
    const within = await read("customerSales.listCustomerSales", {}, { where: { date: { min: from, max: to }, paymentStatus: ["paid", "partial"] } });
    expect(within.total).toBe(all.result.filter((row: any) => row.date >= from && row.date <= to && row.paymentStatus !== "unpaid").length);
    // Through a sale's lines, and in any letter case.
    const line = (await read("customerSales.listCustomerSales", {}, { limit: 1 })).result[0].items[0];
    expect((await read("customerSales.listCustomerSales", {}, { where: { "items.name": line.name.toUpperCase() } })).total).toBeGreaterThan(0);
  });

  it("pages every list of an answer that has several", async () => {
    const calendar = await read("calendar.listCalendarPageData", { from: "2026-11-01", to: "2027-01-31" }, { limit: 2 });
    expect(calendar.total).toMatchObject({ events: expect.any(Number) });
    expect(calendar.result.events).toHaveLength(2);
    expect(calendar).toMatchObject({ truncated: true, nextOffset: 2 });
  });

  it("keeps a list's answer short and a record whole", async () => {
    const heavy = await read("activity.list");
    expect(JSON.stringify(heavy.result).length).toBeLessThan(ANSWER_MAX * 1.05);
    if (heavy.total.entries > heavy.result.entries.length) expect(heavy.nextOffset).toBe(heavy.result.entries.length);

    // A record with more lines than a page has rows comes back with all of them: saved back, none is lost.
    const [item] = (await read("catalog.listCatalogItems", {}, { limit: 1 })).result;
    const [customer] = (await read("customers.listCustomers", {}, { limit: 1 })).result;
    const items = Array.from({ length: 60 }, (_, n) => ({ catalogItemId: item.id, quantity: n + 1 }));
    const { result: quote } = await change("quotes.upsertQuote", { customerId: customer.id, issueDate: "2026-12-24", items });
    expect((await read("quotes.getQuote", { id: quote.id })).result.items).toHaveLength(60);
    const { changed } = await run("update_record", { operation: "quotes.upsertQuote", id: quote.id, version: quote.version, set: { notes: "Sixty lines" } });
    expect(Object.keys(changed)).toEqual(["notes"]);
  });

  it("gives moments on the business's clock, one id, and no empty field in a list", async () => {
    const [row] = (await read("invoices.listInvoices", {}, { limit: 1 })).result;
    expect(row.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    expect(row.id).toMatch(/^INV-/);
    expect(row).not.toHaveProperty("publicId");
    expect(JSON.stringify(row)).not.toContain(":null");
    expect((await read("customers.getCustomer", { id: (await read("customers.listCustomers")).result[0].id })).result).toHaveProperty("taxId");
  });

  it("says why an answer is empty or short", async () => {
    const { total } = await read("customers.listCustomers");
    expect(await read("customers.listCustomers", {}, { query: "nobody at all" })).toMatchObject({ result: [], total: 0, notes: [`None of the ${total} records matches your query.`] });
    expect((await read("customers.listCustomers", {}, { offset: 5_000 })).notes).toEqual(["offset 5000 is past the last of them."]);
    expect((await read("customers.listCustomers", {}, { limit: 3 }, tokens.blind)).notes).toContain("Money fields are left out: this grant does not see prices.");
  });

  it("says what a field holds when no row has the value asked for", async () => {
    const sales = (where: Record<string, unknown>) => read("customerSales.listCustomerSales", {}, { where });
    const { notes } = await sales({ paymentStatus: "open" });
    expect(notes).toContainEqual(expect.stringMatching(/^None has paymentStatus "open"\. It holds ("(paid|unpaid|partial)"(, )?)+\.$/));
    const of = (where: Record<string, unknown>) => refusal("read_records", { operation: "customerSales.listCustomerSales", where });
    expect(await of({ date: { from: "2026-12-01" } })).toMatchObject({ details: { fields: [{ field: "where.date", problem: expect.stringContaining("not from"), allowed: ["min", "max"] }] } });
    expect(await of({ date: { min: "December" } })).toMatchObject({ details: { fields: [{ field: "where.date.min", problem: expect.stringContaining("YYYY-MM-DD") }] } });
    expect(await of({ amount: { min: "100" } })).toMatchObject({ details: { fields: [{ field: "where.amount.min", problem: expect.stringContaining("a number") }] } });
  });

  it("knows a field nobody filled in from one that does not exist", async () => {
    const { result: added } = await change("locations.upsertLocation", { name: "Depot", type: "warehouse" });
    const places = (list: Record<string, unknown>) => read("locations.listLocations", {}, { query: added.id, ...list });
    expect((await places({ where: { notes: null } })).total).toBe(1);
    expect(await places({ where: { notes: "Behind the shop" }, fields: ["name", "notes"] })).toMatchObject({ total: 0, notes: expect.arrayContaining([expect.stringContaining("notes is empty in every one of them")]) });
    expect(await refusal("read_records", { operation: "locations.listLocations", where: { note: "x" } })).toMatchObject({ details: { fields: [{ field: "where.note", problem: expect.stringContaining("Did you mean notes?") }] } });
    // Of one record too, a field that is not there is refused rather than left out.
    expect(await refusal("read_records", { operation: "locations.getLocation", arguments: { id: added.id }, fields: ["nme"] })).toMatchObject({ details: { fields: [{ field: "fields.nme", problem: expect.stringContaining("Did you mean name?") }] } });
  });

  it("leaves what is long and the same on every row out of a list, and says so", async () => {
    const list = await read("invoices.listInvoices", {}, { limit: 3 });
    expect(JSON.stringify(list.result)).not.toContain("issuerSnapshot");
    expect(list.notes).toContainEqual(expect.stringMatching(/^Left out of a list: .*issuerSnapshot/));
    expect((await read("invoices.listInvoices", {}, { limit: 1, fields: ["issuerSnapshot"] })).result[0]).toHaveProperty("issuerSnapshot");
    expect((await read("invoices.getInvoice", { id: list.result[0].id })).result).toHaveProperty("issuerSnapshot");
  });

  it("refuses what it cannot do, naming what it can", async () => {
    const of = (input: Record<string, unknown>, token?: string) => refusal("read_records", { operation: "customers.listCustomers", ...input }, token);
    expect(await of({ arguments: { city: "Athens" } })).toMatchObject({ code: "VALIDATION_ERROR", details: { fields: [{ field: "city" }], arguments: {} } });
    expect(await of({ where: { town: "Athens" } })).toMatchObject({ details: { fields: [{ field: "where.town", allowed: expect.arrayContaining(["city", "phone"]) }] } });
    expect(await of({ sort: "-emial" })).toMatchObject({ details: { fields: [{ field: "sort.emial", problem: expect.stringContaining("Did you mean email?") }] } });
    expect(await of({ where: { creditLimit: 500 } }, tokens.blind)).toMatchObject({ code: "AGENT_NOT_ALLOWED", details: { why: "prices_off" } });
    // A list that holds prices may be asked for: it comes without them.
    const lines = await read("customerSales.listCustomerSales", {}, { limit: 1, fields: ["items"] }, tokens.blind);
    expect(lines.result[0].items[0]).toHaveProperty("quantity");
    expect(JSON.stringify(lines.result)).not.toMatch(/price|total/i);
    expect(await of({ filter: "x", limit: 0 })).toMatchObject({ details: { fields: [{ field: "filter" }, { field: "limit", problem: "must be at least 1" }] } });
    expect(await refusal("read_records", {})).toMatchObject({ details: { fields: [{ field: "operation", problem: "is required, and is missing" }] } });
    expect(await refusal("read_records", { operation: "customers.getCustomer" })).toMatchObject({ details: { fields: [{ field: "arguments.id" }] } });
    expect(await refusal("read_records", { operation: "customers.getCustomer", arguments: { id: "CUS-NOTTHERE" } })).toMatchObject({ code: "RECORD_NOT_FOUND", details: { id: "CUS-NOTTHERE" } });
    expect(await refusal("read_records", { operation: "customers.getCustomer", arguments: { id: (await read("customers.listCustomers")).result[0].id }, limit: 5 })).toMatchObject({
      details: { fields: [{ field: "limit", problem: expect.stringContaining("gives one record") }] },
    });
  });

  it("takes lists and objects some clients send as text", async () => {
    const asText = await run("read_records", { operation: "customers.listCustomers", arguments: "{}", fields: '["phone"]', limit: "2" });
    expect(asText.result).toHaveLength(2);
  });
});

describe("finding records", () => {
  it("finds one of any kind by its name, number, phone or id, and says how to open it", async () => {
    const [customer] = (await read("customers.listCustomers", {}, { where: { companyName: { min: "" } }, limit: 1 })).result;
    const byName = await run("find_records", { query: customer.companyName.toLowerCase() });
    expect(byName.items[0]).toMatchObject({ kind: "customer", id: customer.id, label: customer.companyName, open: "customers.getCustomer" });
    // The same phone, typed as a person would.
    const digits = customer.phone.replace(/\D/g, "").slice(-10);
    expect((await run("find_records", { query: `${digits.slice(0, 3)} ${digits.slice(3, 6)}-${digits.slice(6)}` })).items.map((one: { id: string }) => one.id)).toContain(customer.id);
    expect((await run("find_records", { query: customer.id })).items[0].id).toBe(customer.id);

    const invoice = (await read("invoices.listInvoices", {}, { limit: 1 })).result[0];
    expect((await run("find_records", { query: invoice.documentNumber, kinds: ["invoice"] })).items).toEqual([
      { kind: "invoice", id: invoice.id, label: invoice.documentNumber, detail: expect.stringContaining(invoice.issueDate), version: invoice.version, open: "invoices.getInvoice" },
    ]);
  });

  it("shows no money, and says which kinds it could not search", async () => {
    const found = await run("find_records", { query: "a", limit: 50 }, tokens.stock);
    expect(found.items.map((one: { kind: string }) => one.kind)).toEqual(expect.arrayContaining(["inventory item", "catalog item"]));
    expect(found.items.filter((one: { kind: string }) => !["inventory item", "catalog item"].includes(one.kind))).toEqual([]);
    expect(found.notes.at(-1)).toMatch(/^Not searched, because their area is off for you: customer \(sales\)/);
    expect(await refusal("find_records", { query: "x", kinds: ["customer"] }, tokens.stock)).toMatchObject({ code: "AGENT_NOT_ALLOWED", details: { why: "area_off", area: "sales" } });
    expect((await run("find_records", { query: "zzz nothing" })).notes[0]).toContain('Nothing matches "zzz nothing"');
  });
});

describe("finding the way", () => {
  it("tells an agent the day, the money, what it may do and what waits", async () => {
    const overview = await run("business_overview");
    expect(overview).toMatchObject({
      business: { today: "2026-12-24", now: "2026-12-24T12:00", timeZone: "Europe/Athens", currency: "EUR", name: expect.any(String) },
      youMay: { read: true, change: true, seePrices: true, areasOff: [] },
      needsAttention: { readWith: "reminders.listReminders", receivable: expect.any(Number) },
    });
    const limited = await run("business_overview", {}, tokens.stock);
    expect(limited).toMatchObject({ business: { currency: "EUR" }, youMay: { change: false, areas: ["stock"] } });
    expect(limited.guide.join(" ")).not.toMatch(/update_record|change_records/); // it may only read
    expect(limited).not.toHaveProperty("needsAttention");
    expect(limited.business).not.toHaveProperty("name");
  });

  it("lists operations by name, and some of them in full", async () => {
    const index = await run("list_operations");
    expect(index.operations.length).toBeGreaterThan(100);
    expect(index.operations[0]).toEqual({ operation: "accountant.getExport", area: "business", kind: "read", summary: expect.any(String) });
    expect(JSON.stringify(index).length).toBeLessThan(25_000);

    const [quote] = (await run("list_operations", { operations: ["quotes.upsertQuote"] })).operations;
    expect(quote).toMatchObject({ summary: expect.any(String), note: expect.any(String), arguments: { "customerId?": "string", "issueDate?": "YYYY-MM-DD" }, example: { customerId: expect.any(String) } });
    const names = async (search: string, token?: string) => (await run("list_operations", { search }, token)).operations.map((one: { operation: string }) => one.operation);
    expect(await names("receive order")).toContain("purchaseOrders.receivePurchaseOrder");
    expect(await names("receive order", tokens.stock)).toEqual([]);
    // Words nobody wrote down still lead to the operations that have the most of them.
    const nearest = await run("list_operations", { search: "customer payment instalments" });
    expect(nearest.operations.map((one: { operation: string }) => one.operation)).toContain("customerSales.upsertCustomerSale");
    expect(nearest.notes).toContainEqual(expect.stringContaining("No operation has all of these words"));
    // One name that is off or mistyped does not cost the answer about the others.
    const some = await run("list_operations", { operations: ["inventory.listInventoryItems", "quotes.getQuote", "inventory.listStocks"] }, tokens.stock);
    expect(some.operations.map((one: { operation: string }) => one.operation)).toEqual(["inventory.listInventoryItems"]);
    expect(some.notes).toEqual(expect.arrayContaining([expect.stringContaining("quotes.getQuote is off for you"), expect.stringContaining('no operation named "inventory.listStocks"')]));
    // Without See prices nothing about money is described.
    expect(JSON.stringify(await run("list_operations", { area: "stock" }, tokens.blind))).not.toMatch(/"(costPrice|sellingPrice|defaultPrice)\??"/);
  });

  it("answers a mistyped or closed operation with what to use instead", async () => {
    expect(await refusal("read_records", { operation: "customers.listCustomer" })).toMatchObject({
      code: "RPC_NOT_FOUND", details: { didYouMean: expect.arrayContaining(["customers.listCustomers"]) }, next: expect.stringContaining("customers.listCustomers"),
    });
    expect(await refusal("read_records", { operation: "quotes.upsertQuote" })).toMatchObject({ code: "AGENT_NOT_ALLOWED", next: "Send the same operation and arguments to change_records.", retry: "after_fixing" });
    expect(await refusal("change_records", { operation: "customers.deleteCustomer", arguments: { id: "CUS-1" } })).toMatchObject({ code: "AGENT_NOT_ALLOWED", retry: "never" });
    expect(await refusal("list_operations", { area: "money" })).toMatchObject({ details: { fields: [{ field: "area", allowed: [...AGENT_AREAS] }] } });
  });
});
