import { describe, expect, it } from "vitest";

import { documentWording, lineName } from "./document-wording";

describe("a document line's name", () => {
  const wording = documentWording("en");

  it("is its own name, else its notes; blank text counts as none", () => {
    expect(lineName(["Oil filter", "spare"], wording)).toBe("Oil filter");
    expect(lineName(["", "Brake check"], wording)).toBe("Brake check");
    expect(lineName([null, "  "], wording)).toBe("Item");
  });

  it("names an unnamed repair order line its work, in the document's language", () => {
    expect(lineName([undefined], wording, "repair_order")).toBe("Repair work");
    expect(lineName([undefined], documentWording("el"), "repair_order")).toBe(documentWording("el").source.repairWork);
    expect(lineName([undefined], wording, "quote")).toBe("Item");
  });
});
