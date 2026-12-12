import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import RecurringExpensesPanel from "./RecurringExpensesPanel";
import { queryClient } from "@/lib/query-client";

afterEach(() => queryClient.clear());

describe("RecurringExpensesPanel", () => {
  it("says the list failed to load and offers a retry instead of loading forever", async () => {
    // The local service fails the first read of the list and answers the retry.
    let listReads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (!url.endsWith("/recurringExpenses.listRecurringExpenses")) return Response.json(null);
        listReads += 1;
        return listReads === 1 ? Response.json({ code: "INTERNAL_ERROR", message: "offline" }, { status: 500 }) : Response.json([]);
      }),
    );
    render(
      <QueryClientProvider client={queryClient}>
        <RecurringExpensesPanel />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load data. Please try again.");
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(listReads).toBe(2);
  });
});
