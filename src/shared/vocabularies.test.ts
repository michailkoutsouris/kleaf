import { describe, expect, it } from "vitest";

import { actionStatuses, hasStatus, statusMove, statusesOutOfReach } from "./vocabulary";
import {
  CLOSED_LISTING_STATUSES,
  CLOSED_RENTAL_STATUSES,
  CLOSED_REPAIR_ORDER_STATUSES,
  EDITABLE_QUOTE_STATUSES,
  LOCKED_LISTING_STATUSES,
  LOCKED_QUOTE_STATUSES,
  LOCKED_RENTAL_STATUSES,
  LOCKED_REPAIR_ORDER_STATUSES,
  PURCHASE_ORDER_MACHINE,
  PURCHASE_ORDER_STATUSES,
  QUOTE_MACHINE,
  REPAIR_ORDER_MACHINE,
  REPAIR_ORDER_STATUSES,
  agingBucketOf,
  followUpState,
  type LeadStage,
} from "./vocabularies";

describe("actionStatuses", () => {
  it("names the statuses only a dedicated action reaches", () => {
    expect(actionStatuses(REPAIR_ORDER_MACHINE)).toEqual(["completed", "invoiced"]);
    expect(actionStatuses(PURCHASE_ORDER_MACHINE)).toEqual(["partial", "received"]);
  });
});

describe("locked statuses", () => {
  it("are statuses the window already treats as closed, so it never offers an edit the service refuses", () => {
    for (const status of LOCKED_REPAIR_ORDER_STATUSES) expect(CLOSED_REPAIR_ORDER_STATUSES).toContain(status);
    for (const status of LOCKED_RENTAL_STATUSES) expect(CLOSED_RENTAL_STATUSES).toContain(status);
    for (const status of LOCKED_LISTING_STATUSES) expect(CLOSED_LISTING_STATUSES).toContain(status);
    for (const status of LOCKED_QUOTE_STATUSES) expect(EDITABLE_QUOTE_STATUSES).not.toContain(status);
  });

  it("match a stored status column, which may be empty", () => {
    expect(hasStatus(LOCKED_QUOTE_STATUSES, "accepted")).toBe(true);
    expect(hasStatus(LOCKED_QUOTE_STATUSES, "sent")).toBe(false);
    expect(hasStatus(LOCKED_QUOTE_STATUSES, null)).toBe(false);
  });
});

describe("statusMove", () => {
  it("tells a plain move from an action, a final status and a bad start", () => {
    expect(statusMove(REPAIR_ORDER_MACHINE, "draft", "draft")).toBe("same");
    expect(statusMove(REPAIR_ORDER_MACHINE, "draft", "in_progress")).toBe("move");
    expect(statusMove(REPAIR_ORDER_MACHINE, "in_progress", "completed")).toBe("action");
    expect(statusMove(REPAIR_ORDER_MACHINE, "invoiced", "draft")).toBe("refused");
    expect(statusMove(REPAIR_ORDER_MACHINE, null, "estimate")).toBe("move");
    expect(statusMove(PURCHASE_ORDER_MACHINE, null, "closed")).toBe("refused");
    expect(statusMove(PURCHASE_ORDER_MACHINE, "ordered", "approved")).toBe("refused");
    // A draft or pending order may be placed directly (the approval threshold is the service's own check),
    // and one placed outside the app may start as ordered; a placed order does not go back.
    expect(statusMove(PURCHASE_ORDER_MACHINE, "draft", "ordered")).toBe("move");
    expect(statusMove(PURCHASE_ORDER_MACHINE, "pending", "ordered")).toBe("move");
    expect(statusMove(PURCHASE_ORDER_MACHINE, null, "ordered")).toBe("move");
    expect(statusMove(PURCHASE_ORDER_MACHINE, "ordered", "draft")).toBe("refused");
    // Quotes: draft → sent/declined, sent → declined, accepted through accept only, accepted and declined final.
    expect(statusMove(QUOTE_MACHINE, "draft", "sent")).toBe("move");
    expect(statusMove(QUOTE_MACHINE, "draft", "accepted")).toBe("action");
    expect(statusMove(QUOTE_MACHINE, "sent", "draft")).toBe("refused");
    expect(statusMove(QUOTE_MACHINE, "sent", "declined")).toBe("move");
    expect(statusMove(QUOTE_MACHINE, "sent", "accepted")).toBe("action");
    expect(statusMove(QUOTE_MACHINE, "declined", "sent")).toBe("refused");
    expect(statusMove(QUOTE_MACHINE, "declined", "accepted")).toBe("refused");
    expect(statusMove(QUOTE_MACHINE, "accepted", "declined")).toBe("refused");
  });
});

describe("statusesOutOfReach", () => {
  it("disables what no plain move reaches, unless the menu runs that action itself", () => {
    const all = REPAIR_ORDER_STATUSES.values;
    expect(statusesOutOfReach(REPAIR_ORDER_MACHINE, all, "in_progress")).toEqual(["completed", "invoiced"]);
    expect(statusesOutOfReach(REPAIR_ORDER_MACHINE, all, "in_progress", ["complete"])).toEqual(["invoiced"]);
    // A final status keeps only itself.
    expect(statusesOutOfReach(REPAIR_ORDER_MACHINE, all, "invoiced")).toEqual(all.filter((s) => s !== "invoiced"));
    expect(statusesOutOfReach(PURCHASE_ORDER_MACHINE, PURCHASE_ORDER_STATUSES.values, "received")).toEqual([
      "draft",
      "pending",
      "approved",
      "ordered",
      "partial",
      "cancelled",
    ]);
  });
});

describe("agingBucketOf", () => {
  it("splits at 30, 60 and 90 days, with everything older in the last bucket", () => {
    expect([0, 30, 31, 60, 61, 90, 91, 120, 121, 400].map(agingBucketOf)).toEqual([
      "current",
      "current",
      "d30",
      "d30",
      "d60",
      "d60",
      "d90",
      "d90",
      "d90",
      "d90",
    ]);
  });
});

describe("a lead's follow-up state", () => {
  const lead = (stage: LeadStage, nextFollowUpAt: string | null) => ({ stage, nextFollowUpAt });
  it.each([
    [lead("won", "2026-12-01"), "closed"],
    [lead("new", null), "unscheduled"],
    [lead("new", "2026-12-12"), "due"],
    [lead("offer", "2026-12-01"), "due"],
    [lead("new", "2026-12-13"), "upcoming"],
  ] as const)("%o on 12 December is %s", (value, state) => {
    expect(followUpState(value, "2026-12-12")).toBe(state);
  });
});
