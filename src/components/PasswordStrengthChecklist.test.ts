import { describe, expect, it } from "vitest";

import { getPasswordsMatchRequirement } from "@/components/PasswordStrengthChecklist";

describe("getPasswordsMatchRequirement", () => {
  it("returns false when password is empty", () => {
    expect(getPasswordsMatchRequirement("", "abc")).toBe(false);
  });

  it("returns false when confirmation is empty", () => {
    expect(getPasswordsMatchRequirement("abc", "")).toBe(false);
  });

  it("returns false when both values are empty", () => {
    expect(getPasswordsMatchRequirement("", "")).toBe(false);
  });

  it("returns true when both values match", () => {
    expect(getPasswordsMatchRequirement("abc123!A", "abc123!A")).toBe(true);
  });

  it("returns false when both values are present but different", () => {
    expect(getPasswordsMatchRequirement("abc123!A", "abc123!B")).toBe(false);
  });
});
