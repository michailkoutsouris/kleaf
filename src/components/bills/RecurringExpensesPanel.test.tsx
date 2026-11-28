import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import RecurringExpensesPanel from "@/components/bills/RecurringExpensesPanel";

const refetch = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: () => ({ data: undefined, error: new Error("offline"), refetch }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/use-organization-currency", () => ({ useOrganizationCurrency: () => ({ currencyCode: "EUR" }) }));

describe("RecurringExpensesPanel", () => {
  it("says the list failed to load and offers a retry instead of loading forever", () => {
    render(<RecurringExpensesPanel />);

    expect(screen.getByRole("alert")).toHaveTextContent("Unable to load data. Please try again.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
