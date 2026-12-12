import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import RecurringExpensesPanel from "./RecurringExpensesPanel";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc } from "@/test/service";

describe("RecurringExpensesPanel", () => {
  it("says the list failed to load and offers a retry instead of loading forever", async () => {
    // The local service fails the first read of the list and answers the retry.
    let listReads = 0;
    serveRpc({
      "recurringExpenses.listRecurringExpenses": () => {
        listReads += 1;
        return listReads === 1 ? refusal("INTERNAL_ERROR", "offline", 500) : [];
      },
    });
    renderInApp(<RecurringExpensesPanel />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load data. Please try again.");
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(listReads).toBe(2);
  });
});
