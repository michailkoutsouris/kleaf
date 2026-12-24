// Every link the service or the business file can hold must resolve to a route
// the page reads: a mistyped Vehicles tab once sent listing reminders to Rentals.
import { describe, expect, it } from "vitest";

import { MODULES } from "@/lib/modules";
import { LINK_TARGETS, RECORD_LINK_TARGETS } from "@/shared/links";

import { resolveLink } from "./toast-actions";

describe("resolveLink", () => {
  it.each(LINK_TARGETS)("resolves %s to an in-app route with a label", (to) => {
    const { label, to: route } = resolveLink({ to, id: "CUS-1" });
    expect(label).not.toBe("");
    expect(route).toMatch(/^\/(operations|settings)\//);
  });

  it("opens listings on the Listings tab of Vehicles", () => {
    expect(resolveLink({ to: "listings" }).to).toBe("/operations/vehicles?tab=listings");
  });

  it.each(["repairOrders", "jobHours", "workshopAppointments", "rentals", "listings", "checkInLog"] as const)(
    "opens %s on a tab Vehicles accepts",
    (to) => {
      const route = new URL(resolveLink({ to }).to, "http://app");
      expect(route.pathname).toBe("/operations/vehicles");
      expect(MODULES.vehicles.tabs.map((tab) => tab.id)).toContain(route.searchParams.get("tab"));
    },
  );

  it.each(RECORD_LINK_TARGETS)("URI-encodes the record id for %s", (to) => {
    expect(resolveLink({ to, id: "A/B?c=1&d" }).to).toContain(encodeURIComponent("A/B?c=1&d"));
  });
});
