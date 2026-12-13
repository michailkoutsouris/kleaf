import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { DocumentSeriesSettingsCard } from "./DocumentSeriesSettingsCard";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";

const settings: RpcFixture<"settings.getSettings"> = {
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
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  service = serveRpc({
    "settings.getSettings": settings,
    "settings.saveDocumentSeries": ({ expectedVersion }) => ({ version: (expectedVersion ?? 0) + 1 }),
  });
});

const renderCard = () => renderInApp(<DocumentSeriesSettingsCard />);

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
      expect(service.sent("settings.saveDocumentSeries")).toEqual([
        expect.objectContaining({ kind: "invoice", prefix: "A/26", yearlyReset: false, expectedVersion: 7 }),
        expect.objectContaining({ kind: "quote", prefix: "QUO", yearlyReset: true, expectedVersion: 8 }),
      ]),
    );
  });
});
