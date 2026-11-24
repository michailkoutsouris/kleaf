import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import CatalogManualTemplateFields, {
  type CatalogManualTemplateState,
} from "@/components/catalog/CatalogManualTemplateFields";

function Harness({
  initial,
}: {
  initial: CatalogManualTemplateState;
}) {
  // Tiny controlled wrapper so the test can drive state through the
  // component's `onChange` contract without rendering the full catalog dialog.
  const [state, setState] = useStateLocal(initial);
  return (
    <CatalogManualTemplateFields
      state={state}
      onChange={(field, value) =>
        setState((prev) => ({ ...prev, [field]: value }))
      }
    />
  );
}

// Vitest doesn't bring React's useState into scope when we don't import it;
// import it lazily so the test stays self-contained.
import * as React from "react";
function useStateLocal<T>(initial: T) {
  return React.useState<T>(initial);
}

describe("CatalogManualTemplateFields AADE hint", () => {
  it("renders no hint when the user has not typed a category code yet", () => {
    render(
      <Harness
        initial={{
          categoryCode: "",
          categoryLabel: "",
          templateName: "",
          itemType: "product",
          description: "",
        }}
      />,
    );
    expect(screen.queryByTestId("manual-item-type-aade-hint")).toBeNull();
  });

  it("surfaces the hint when the picked Item type does not match the AADE category-code inference", async () => {
    const user = userEvent.setup();
    render(
      <Harness
        initial={{
          categoryCode: "",
          categoryLabel: "",
          templateName: "",
          itemType: "product",
          description: "",
        }}
      />,
    );
    // Type a category code that the AADE classifier resolves to "service".
    await user.type(
      screen.getByPlaceholderText(/e\.g\. 5610/i),
      "5610",
    );
    const hint = await screen.findByTestId("manual-item-type-aade-hint");
    expect(hint).toHaveTextContent(/aade category code determines/i);
    expect(hint).toHaveTextContent(/service/i);
  });

  it("hides the hint when the picked Item type already matches the inferred type", async () => {
    const user = userEvent.setup();
    render(
      <Harness
        initial={{
          categoryCode: "",
          categoryLabel: "",
          templateName: "",
          itemType: "service",
          description: "",
        }}
      />,
    );
    await user.type(
      screen.getByPlaceholderText(/e\.g\. 5610/i),
      "5610",
    );
    expect(screen.queryByTestId("manual-item-type-aade-hint")).toBeNull();
  });

  it("hides the hint when the category code does not classify (non-numeric / unknown)", async () => {
    const user = userEvent.setup();
    render(
      <Harness
        initial={{
          categoryCode: "",
          categoryLabel: "",
          templateName: "",
          itemType: "product",
          description: "",
        }}
      />,
    );
    await user.type(screen.getByPlaceholderText(/e\.g\. 5610/i), "abc");
    expect(screen.queryByTestId("manual-item-type-aade-hint")).toBeNull();
  });
});
