import { describe, expect, it } from "vitest";

import { setLanguage } from "@/lib/i18n";
import { CrownIcon } from "@/components/ui/phosphor-icons";
import { countBy, defineVocabulary } from "@/lib/vocabulary";

const STATUS = defineVocabulary<"draft" | "sold">(
  {
    draft: { label: "Draft", tone: "neutral" },
    sold: { label: "Sold", tone: "success" },
  },
  { sold: CrownIcon },
);

describe("defineVocabulary", () => {
  it("keeps the declared order and gives translated options with their tones", () => {
    expect(STATUS.values).toEqual(["draft", "sold"]);
    expect(STATUS.options(["sold"])).toEqual([
      { value: "draft", label: "Draft", tone: "neutral", disabled: false },
      { value: "sold", label: "Sold", tone: "success", icon: CrownIcon, disabled: true },
    ]);
  });

  it("translates labels and reads an unknown value as itself", () => {
    setLanguage("el");
    expect(STATUS.label("draft")).toBe("Πρόχειρο");
    expect(STATUS.label("archived")).toBe("archived");
    expect(STATUS.label(undefined)).toBe("");
    expect(STATUS.tone("archived")).toBeUndefined();
  });

  it("gives an entry's icon to its option and to icon()", () => {
    expect(STATUS.icon("sold")).toBe(CrownIcon);
    expect(STATUS.icon("draft")).toBeUndefined();
    expect(STATUS.options()[1].icon).toBe(CrownIcon);
  });
});

describe("countBy", () => {
  it("counts rows per value and leaves out rows without one", () => {
    const rows = [{ status: "paid" }, { status: "unpaid" }, { status: "paid" }, { status: null }];
    expect(countBy(rows, (row) => row.status)).toEqual({ paid: 2, unpaid: 1 });
  });
});
