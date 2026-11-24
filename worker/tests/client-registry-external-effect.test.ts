import { describe, expect, it } from "vitest";

import { clientRegistryProviderIdempotencyKey } from "../src/routes/clientRegistry";

describe("client registry external-effect identity", () => {
  it("is stable per organization and registry entry", () => {
    expect(clientRegistryProviderIdempotencyKey("org-1", "DCL-1"))
      .toBe("aade-dcl:org-1:DCL-1");
    expect(clientRegistryProviderIdempotencyKey("org-1", "DCL-1"))
      .toBe(clientRegistryProviderIdempotencyKey("org-1", "DCL-1"));
  });

  it("isolates the same public id across organizations", () => {
    expect(clientRegistryProviderIdempotencyKey("org-1", "DCL-1"))
      .not.toBe(clientRegistryProviderIdempotencyKey("org-2", "DCL-1"));
  });
});
