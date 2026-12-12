import { describe, expect, it } from "vitest";

import { actionStatuses, statusMove, statusesOutOfReach } from "./vocabulary";
import {
  PURCHASE_ORDER_MACHINE,
  PURCHASE_ORDER_STATUSES,
  REPAIR_ORDER_MACHINE,
  REPAIR_ORDER_STATUSES,
  agingBucketOf,
} from "./vocabularies";

describe("actionStatuses", () => {
  it("names the statuses only a dedicated action reaches", () => {
    expect(actionStatuses(REPAIR_ORDER_MACHINE)).toEqual(["completed", "invoiced"]);
    expect(actionStatuses(PURCHASE_ORDER_MACHINE)).toEqual(["partial", "received"]);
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
