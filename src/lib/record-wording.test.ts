import { describe, expect, it } from "vitest";

import { pickerWording } from "./record-wording";

describe("a domain picker's wording", () => {
  it("says none exist yet when there are no records, and no matches when the search found none", () => {
    expect(pickerWording("inventory_supplier", false)).toEqual({
      placeholder: "Pick a supplier",
      searchPlaceholder: "Search suppliers",
      emptyLabel: "No suppliers yet",
    });
    expect(pickerWording("inventory_supplier", true).emptyLabel).toBe("No matches");
  });
});
