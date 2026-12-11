import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LabelValue } from "@/components/ui/label-value";
import { labelValue, setLanguage } from "@/lib/i18n";

afterEach(() => {
  setLanguage("en");
  localStorage.clear();
});

describe("a label beside its value", () => {
  it("is worded by the language: French puts a space before the colon", () => {
    expect(labelValue("Stock", 4)).toBe("Stock: 4");
    expect(labelValue("Stock", 4, "fr")).toBe("Stock : 4");
  });

  it("keeps an element label or value in its place", () => {
    setLanguage("fr");
    const { container } = render(
      <LabelValue label={<strong>Total</strong>}>
        <em>12</em>
      </LabelValue>,
    );
    expect(container.innerHTML).toBe("<strong>Total</strong> : <em>12</em>");
  });
});
