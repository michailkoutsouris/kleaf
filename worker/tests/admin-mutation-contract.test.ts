import { describe, expect, it } from "vitest";

import {
  adminMutations,
  adminMutationScopes,
} from "../src/routes/admin";
import { requireClientMutationId } from "../src/lib/mutation-contract";
import { adminSchemas } from "../src/validation/admin";

const mutationCases = [
  ["admin.setEntitlements", { organizationId: "org-1" }],
  ["admin.setUserBan", { userId: "user-2", banned: true }],
  ["admin.updateLead", { publicId: "LEAD-1", status: "contacted" }],
  ["admin.updateReport", { kind: "feature", id: "report-1", status: "planned" }],
  ["admin.logImpersonation", { targetUserId: "user-2", action: "start" }],
] as const;

describe("platform admin mutation contract", () => {
  it("classifies every mutation under an explicit durable receipt scope", () => {
    expect(adminMutations).toEqual(Object.keys(adminMutationScopes));
    expect(adminMutationScopes).toEqual({
      "admin.setEntitlements": "target-organization",
      "admin.setUserBan": "target-user",
      "admin.updateLead": "actor-user",
      "admin.updateReport": "report-organization",
      "admin.logImpersonation": "actor-user",
    });
  });

  it.each(mutationCases)("preserves mutation identity for %s", (operation, args) => {
    const parsed = adminSchemas[operation].parse({
      ...args,
      clientMutationId: `${operation}-mutation`,
      deviceId: "admin-console",
    });
    expect(requireClientMutationId(parsed)).toBe(`${operation}-mutation`);
  });

  it("accepts an optional positive report version and rejects invalid versions", () => {
    const schema = adminSchemas["admin.updateReport"];
    const args = {
      clientMutationId: "report-update",
      kind: "bug",
      id: "report-2",
      status: "resolved",
    };
    expect(schema.safeParse({ ...args, expectedVersion: 4 }).success).toBe(true);
    expect(schema.safeParse({ ...args, expectedVersion: 0 }).success).toBe(false);
    expect(schema.safeParse({ ...args, expectedVersion: 1.5 }).success).toBe(false);
  });
});
