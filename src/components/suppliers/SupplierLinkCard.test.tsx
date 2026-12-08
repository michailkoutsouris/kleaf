import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/use-organization-currency", () => ({ useOrganizationCurrency: () => ({ currencyCode: "EUR" }) }));

import { SupplierLinkCard } from "./SupplierLinkCard";

const card = (onCommit?: (patch?: object) => void) => {
  const onChange = vi.fn();
  render(
    <SupplierLinkCard index={0} link={{ supplierId: "SUP-1" }} suppliers={[]} onChange={onChange} onCommit={onCommit} onRemove={vi.fn()} />,
  );
  return onChange;
};

describe("SupplierLinkCard", () => {
  it("commits the preferred switch at once, with the patch the state has not taken yet", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();
    const onChange = card(onCommit);
    await user.click(screen.getByRole("switch", { name: "Preferred Supplier" }));
    expect(onChange).toHaveBeenCalledWith({ preferred: true });
    expect(onCommit).toHaveBeenCalledWith({ preferred: true });
  });

  it("commits a typed field when it is left, and only changes it while typing", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();
    const onChange = card(onCommit);
    await user.type(screen.getByLabelText("Lead Time (days)"), "4");
    expect(onChange).toHaveBeenLastCalledWith({ leadTimeDays: 4 });
    expect(onCommit).not.toHaveBeenCalled();
    await user.tab();
    expect(onCommit).toHaveBeenCalledWith();
  });

  it("only changes the draft when the caller saves with its own form", async () => {
    const user = userEvent.setup();
    const onChange = card();
    await user.click(screen.getByRole("switch", { name: "Preferred Supplier" }));
    expect(onChange).toHaveBeenCalledWith({ preferred: true });
  });
});
