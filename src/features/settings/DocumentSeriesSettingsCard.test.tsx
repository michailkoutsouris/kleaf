import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentSeriesSettingsCard } from "./DocumentSeriesSettingsCard";
import { queryClient } from "@/lib/query-client";

const settings = {
  version: 7,
  documentSeries: [
    { kind: "invoice", prefix: "INV", yearlyReset: false },
    { kind: "receipt", prefix: "RCT", yearlyReset: true },
    { kind: "credit_note", prefix: "CRN", yearlyReset: false },
    { kind: "delivery_note", prefix: "DLN", yearlyReset: false },
    { kind: "quote", prefix: "QUO", yearlyReset: false },
  ],
};

/** The local service at settings version 7: each series save answers the version after the one it names. */
let saves: Array<Record<string, unknown>> = [];
beforeEach(() => {
  saves = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const args = JSON.parse(String(init.body));
      if (url.endsWith("/settings.getSettings")) return Response.json(settings);
      saves.push(args);
      return Response.json({ version: args.expectedVersion + 1 });
    }),
  );
});
afterEach(() => queryClient.clear());

const renderCard = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <DocumentSeriesSettingsCard />
    </QueryClientProvider>,
  );

describe("Document series settings", () => {
  it("lists every kind's series with its prefix and yearly restart", async () => {
    renderCard();

    const card = screen.getByRole("region", { name: "Document series" });
    await within(card).findByRole("textbox", { name: "Invoice prefix" });
    for (const [kind, prefix, yearly] of [
      ["Invoice", "INV", false],
      ["Receipt", "RCT", true],
      ["Credit note", "CRN", false],
      ["Delivery note", "DLN", false],
      ["Quote / pro-forma", "QUO", false],
    ] as const) {
      expect(within(card).getByRole("textbox", { name: `${kind} prefix` })).toHaveValue(prefix);
      expect(within(card).getByRole("switch", { name: `${kind}: restart numbering each year` })).toHaveAttribute("aria-checked", String(yearly));
    }
  });

  it("saves every series the owner changed, each at the version the one before it saved", async () => {
    const user = userEvent.setup();
    renderCard();

    const prefix = await screen.findByRole("textbox", { name: "Invoice prefix" });
    await user.clear(prefix);
    await user.type(prefix, "A/26");
    await user.click(screen.getByRole("switch", { name: "Quote / pro-forma: restart numbering each year" }));
    await user.click(screen.getByRole("button", { name: "Save Document series" }));

    // The second save does not wait for the settings read to catch up with the first.
    await waitFor(() =>
      expect(saves).toEqual([
        expect.objectContaining({ kind: "invoice", prefix: "A/26", yearlyReset: false, expectedVersion: 7 }),
        expect.objectContaining({ kind: "quote", prefix: "QUO", yearlyReset: true, expectedVersion: 8 }),
      ]),
    );
  });
});
