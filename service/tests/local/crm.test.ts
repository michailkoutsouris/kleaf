// CRM leads on a business file, through the local service's dispatch. Due
// follow-ups are in the dashboard's Needs attention list
// (needs-attention.test.ts).
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect, versionOf } from "./helpers";

const write = (service: LocalService, name: string, args: Record<string, unknown>) =>
  service.dispatch(name, { clientMutationId: crypto.randomUUID(), ...args }, "desktop") as Promise<any>;
const read = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const FLEET = {
  title: "Fleet service contract",
  contactName: "Kostas P.",
  companyName: "TransHellas",
  phone: "6912345678",
  email: "kostas@transhellas.example",
  source: "referral",
  valueEstimate: 4500,
  nextFollowUpAt: "2026-07-10",
  notes: "5 vans",
};

describe("leads", () => {
  it("refuse an email that is not one plain address, as every record's email", async () => {
    const { service } = await freshBusinessFile();
    await expect(write(service, "crm.upsertLead", { ...FLEET, email: "kostas at transhellas" })).rejects.toMatchObject({ status: 400 });
  });

  it("are created in the new stage, and a repeated client mutation id creates no second lead", async () => {
    const { service } = await freshBusinessFile();
    const lead = await write(service, "crm.upsertLead", { ...FLEET, clientMutationId: "l1" });
    expect(lead).toMatchObject({ stage: "new", valueEstimate: 4500, nextFollowUpAt: "2026-07-10" });
    expect(lead.id).toMatch(/^LED-/);

    const replay = await write(service, "crm.upsertLead", { ...FLEET, clientMutationId: "l1" });
    expect(replay.id).toBe(lead.id);
    expect(await read(service, "crm.listLeads")).toHaveLength(1);
  });

  it("move through the pipeline, logging each stage change on the lead's timeline beside manual activities", async () => {
    const { service } = await freshBusinessFile();
    const lead = await write(service, "crm.upsertLead", FLEET);

    expect((await write(service, "crm.updateLeadStage", { id: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id), stage: "contacted" })).stage).toBe("contacted");
    await write(service, "crm.updateLeadStage", { id: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id), stage: "offer" });
    await write(service, "crm.addActivity", { leadId: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id), kind: "call", body: "Discussed pricing", happenedAt: 1_783_000_000_000 });
    await write(service, "crm.addActivity", { leadId: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id), kind: "meeting", body: "Site visit", happenedAt: 1_784_000_000_000 });

    const timeline = await read(service, "crm.listActivities", { leadId: lead.id });
    expect(timeline.map((a: { kind: string }) => a.kind)).toEqual(["stage_change", "stage_change", "meeting", "call"]);
    expect(timeline.filter((a: { kind: string }) => a.kind === "stage_change").map((a: { body: string }) => a.body).sort()).toEqual([
      "contacted → offer",
      "new → contacted",
    ]);
    await expect(
      write(service, "crm.addActivity", { leadId: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id), kind: "stage_change", body: "x" }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    const lost = await write(service, "crm.updateLeadStage", { id: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id), stage: "lost", lostReason: "price" });
    expect(lost.lostAt).toEqual(expect.any(Number));
    expect(lost.lostReason).toBe("price");
  });

  it("are deleted with their activities and filtered by stage", async () => {
    const { service, path } = await freshBusinessFile();
    const kept = await write(service, "crm.upsertLead", FLEET);
    const gone = await write(service, "crm.upsertLead", { title: "One-off detailing" });
    await write(service, "crm.addActivity", { leadId: gone.id, expectedVersion: await versionOf(service, "crm.listLeads", gone.id), kind: "note", body: "Asked for a quote" });
    await write(service, "crm.updateLeadStage", { id: kept.id, expectedVersion: await versionOf(service, "crm.listLeads", kept.id), stage: "offer" });

    expect(await write(service, "crm.deleteLead", { id: gone.id })).toEqual({ success: true });
    expect((await read(service, "crm.listLeads")).map((l: { id: string }) => l.id)).toEqual([kept.id]);
    expect(await read(service, "crm.listLeads", { stage: "offer" })).toHaveLength(1);
    expect(await read(service, "crm.listLeads", { stage: "new" })).toHaveLength(0);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM lead_activities WHERE lead_id = ? AND deleted_at IS NULL", gone.id)).toEqual([
      { n: 0 },
    ]);
  });
});

describe("converting a lead", () => {
  it("creates exactly one customer carrying the lead's contact, and a repeated conversion returns that customer", async () => {
    const { service, path } = await freshBusinessFile();
    const lead = await write(service, "crm.upsertLead", FLEET);

    const converted = await write(service, "crm.convertLead", { id: lead.id, expectedVersion: lead.version, clientMutationId: "cv1" });
    expect(converted.stage).toBe("won");
    expect(converted.customerId).toMatch(/^CUS-/);
    const repeated = await write(service, "crm.convertLead", { id: lead.id, expectedVersion: lead.version, clientMutationId: "cv1" });
    expect(repeated).toEqual(converted);
    const again = await write(service, "crm.convertLead", { id: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id), clientMutationId: "cv2" });
    expect(again.customerId).toBe(converted.customerId);

    const db = await inspect(path);
    expect(db.all("SELECT public_id, full_name, company_name, notes FROM customers")).toEqual([
      {
        public_id: converted.customerId,
        full_name: "Kostas P.",
        company_name: "TransHellas",
        notes: null,
      },
    ]);
  });

  it("gives the new customer the business country, not a fixed one", async () => {
    const { service } = await freshBusinessFile({}, { country: "DE" });
    const lead = await write(service, "crm.upsertLead", FLEET);

    const converted = await write(service, "crm.convertLead", { id: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id) });

    expect(await read(service, "customers.getCustomer", { id: converted.customerId })).toMatchObject({ country: "DEU" });
  });

  it("leaves the country empty when the business has none, and pages show it empty too", async () => {
    const { service } = await freshBusinessFile();
    const lead = await write(service, "crm.upsertLead", FLEET);

    const converted = await write(service, "crm.convertLead", { id: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id) });

    expect(await read(service, "customers.getCustomer", { id: converted.customerId })).toMatchObject({ country: null });
    expect((await read(service, "pageData.getReportsPageData")).customers).toEqual([
      expect.objectContaining({ id: converted.customerId, country: null }),
    ]);
  });
});

describe("winning a lead", () => {
  it("happens only by converting it, so a won lead always has its customer", async () => {
    const { service } = await freshBusinessFile();
    const lead = await write(service, "crm.upsertLead", FLEET);

    await expect(
      write(service, "crm.updateLeadStage", { id: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id), stage: "won" }),
    ).rejects.toThrow("A lead becomes won only through its convert action");
    expect((await read(service, "crm.listLeads"))[0].stage).toBe("new");
  });
});

describe("a customer converted from a lead", () => {
  it.each([
    ["DE", "DEU"],
    ["GB", "GBR"],
    ["OTHER", null],
  ])("is in the business country (%s), not Greece (SPE-18)", async (country, expected) => {
    const { service, path } = await freshBusinessFile({}, { country, currency: "EUR" });
    const lead = await write(service, "crm.upsertLead", FLEET);
    const converted = await write(service, "crm.convertLead", { id: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id) });

    const db = await inspect(path);
    expect(db.all("SELECT country FROM customers WHERE public_id = ?", converted.customerId)).toEqual([{ country: expected }]);
  });
});

describe("due follow-ups", () => {
  it("are the open leads whose next follow-up falls on or before the given date, soonest first", async () => {
    const { service } = await freshBusinessFile();
    const later = await write(service, "crm.upsertLead", { title: "Later", nextFollowUpAt: "2026-07-12" });
    const sooner = await write(service, "crm.upsertLead", { title: "Sooner", nextFollowUpAt: "2026-07-03" });
    await write(service, "crm.upsertLead", { title: "After the date", nextFollowUpAt: "2026-07-13" });
    await write(service, "crm.upsertLead", { title: "No follow-up" });
    const lost = await write(service, "crm.upsertLead", { title: "Lost", nextFollowUpAt: "2026-07-01" });
    await write(service, "crm.updateLeadStage", { id: lost.id, expectedVersion: await versionOf(service, "crm.listLeads", lost.id), stage: "lost" });
    const won = await write(service, "crm.upsertLead", { title: "Won", nextFollowUpAt: "2026-07-01" });
    await write(service, "crm.convertLead", { id: won.id, expectedVersion: await versionOf(service, "crm.listLeads", won.id) });

    const due = await read(service, "crm.listDueFollowUps", { onOrBefore: "2026-07-12" });
    expect(due.map((l: { id: string }) => l.id)).toEqual([sooner.id, later.id]);
    for (const onOrBefore of ["12/07/2026", "2026-02-30"]) {
      await expect(read(service, "crm.listDueFollowUps", { onOrBefore })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }
  });
});

describe("lead changes in History", () => {
  type Entry = { id: string; action: string; entityType: string; entityId: string; changeSource: string };
  const history = async (service: LocalService) =>
    ((await read(service, "activity.list")) as { entries: Entry[] }).entries.slice().reverse(); // oldest first
  const undo = (service: LocalService, id: string) =>
    service.dispatch("activity.reverse", { id, clientMutationId: crypto.randomUUID() }, "desktop");
  const lead = async (service: LocalService, id: string) =>
    ((await read(service, "crm.listLeads")) as { id: string }[]).find((l) => l.id === id);

  it("show the desktop app as their source, and undoing stage changes, activities, deletions and creations restores what was there", async () => {
    const { service } = await freshBusinessFile();
    const created = await write(service, "crm.upsertLead", FLEET);
    await write(service, "crm.updateLeadStage", { id: created.id, expectedVersion: await versionOf(service, "crm.listLeads", created.id), stage: "contacted" });
    const call = await write(service, "crm.addActivity", { leadId: created.id, expectedVersion: await versionOf(service, "crm.listLeads", created.id), kind: "call", body: "Discussed pricing" });
    await write(service, "crm.deleteLead", { id: created.id });

    const entries = await history(service);
    expect(entries.map((e) => [e.action, e.entityType, e.changeSource])).toEqual([
      ["create", "lead", "desktop"],
      ["update", "lead", "desktop"],
      ["create", "lead_activity", "desktop"],
      ["delete", "lead", "desktop"],
    ]);

    // Undoing the deletion brings the lead back with its timeline.
    expect(await undo(service, entries[3].id)).toEqual({ reversed: true });
    expect(await lead(service, created.id)).toMatchObject({ stage: "contacted" });
    const timeline = () => read(service, "crm.listActivities", { leadId: created.id });
    expect((await timeline()).map((a: { kind: string }) => a.kind).sort()).toEqual(["call", "stage_change"]);

    expect(await undo(service, entries[2].id)).toEqual({ reversed: true });
    expect((await timeline()).map((a: { id: string }) => a.id)).not.toContain(call.id);
    expect(await undo(service, entries[1].id)).toEqual({ reversed: true });
    expect(await lead(service, created.id)).toMatchObject({ stage: "new" });
    expect(await undo(service, entries[0].id)).toEqual({ reversed: true });
    expect(await read(service, "crm.listLeads")).toEqual([]);
  });

  it("undo a conversion: the lead first, then the customer it created", async () => {
    const { service } = await freshBusinessFile();
    const created = await write(service, "crm.upsertLead", FLEET);
    const converted = await write(service, "crm.convertLead", { id: created.id, expectedVersion: await versionOf(service, "crm.listLeads", created.id) });
    const entries = await history(service);
    expect(entries.map((e) => [e.action, e.entityType])).toEqual([
      ["create", "lead"],
      ["create", "customer"],
      ["update", "lead"],
    ]);

    expect(await undo(service, entries[1].id)).toEqual({ reversed: false, reason: "blocked", blockers: [{ label: "Lead", count: 1 }] });
    expect(await undo(service, entries[2].id)).toEqual({ reversed: true });
    expect(await lead(service, created.id)).toMatchObject({ stage: "new", customerId: null, wonAt: null });
    expect(await undo(service, entries[1].id)).toEqual({ reversed: true });
    expect(await read(service, "customers.getCustomer", { id: converted.customerId })).toBeNull();
  });
});
