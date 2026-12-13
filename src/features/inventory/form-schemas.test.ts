import { describe, expect, it } from "vitest";

import { inventoryCategorySchema } from "./form-schemas";

describe("inventoryCategorySchema", () => {
  it("trims valid category inputs", () => {
    const parsed = inventoryCategorySchema.parse({
      name: "  Pantry  ",
      description: "  Dry goods  ",
      sortOrder: 4,
    });

    expect(parsed).toEqual({
      name: "Pantry",
      description: "Dry goods",
      sortOrder: 4,
    });
  });
});
