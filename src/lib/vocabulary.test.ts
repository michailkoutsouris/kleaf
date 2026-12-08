import { afterEach, describe, expect, it } from "vitest";

import { setLanguage } from "@/lib/i18n";
import { CrownIcon } from "@/components/ui/phosphor-icons";
import { defineVocabulary } from "@/lib/vocabulary";

const STATUS = defineVocabulary<"draft" | "sold">(
  {
    draft: { label: "Draft", tone: "neutral" },
    sold: { label: "Sold", tone: "success" },
  },
  { sold: CrownIcon },
);

afterEach(() => setLanguage("en"));

describe("defineVocabulary", () => {
  it("keeps the declared order and gives translated options with their tones", () => {
    setLanguage("en");
    expect(STATUS.values).toEqual(["draft", "sold"]);
    expect(STATUS.options(["sold"])).toEqual([
      { value: "draft", label: "Draft", tone: "neutral", disabled: false },
      { value: "sold", label: "Sold", tone: "success", icon: CrownIcon, disabled: true },
    ]);
  });

  it("translates labels and reads an unknown value as itself", () => {
    setLanguage("el");
    expect(STATUS.label("draft")).not.toBe("Draft");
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
