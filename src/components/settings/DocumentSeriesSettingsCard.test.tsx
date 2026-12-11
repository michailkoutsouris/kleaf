import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentSeriesSettingsCard } from "@/components/settings/DocumentSeriesSettingsCard";

const saveDocumentSeriesMock = vi.hoisted(() => vi.fn());
const settings = vi.hoisted(() => ({
  documentSeries: [
    { kind: "invoice", prefix: "INV", yearlyReset: false },
    { kind: "receipt", prefix: "RCT", yearlyReset: true },
    { kind: "credit_note", prefix: "CRN", yearlyReset: false },
    { kind: "delivery_note", prefix: "DLN", yearlyReset: false },
    { kind: "quote", prefix: "QUO", yearlyReset: false },
  ],
}));

vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: settings }) }));
vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/settings-storage", () => ({
  saveDocumentSeries: (...args: unknown[]) => saveDocumentSeriesMock(...args),
}));

let savedVersion = 0;
beforeEach(() => {
  savedVersion = 7;
  saveDocumentSeriesMock.mockReset().mockImplementation(async () => ({ version: ++savedVersion }));
});

describe("Document series settings", () => {
  it("lists every kind's series with its prefix and yearly restart", () => {
    render(<DocumentSeriesSettingsCard />);

    const card = screen.getByRole("region", { name: "Document series" });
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
    render(<DocumentSeriesSettingsCard />);

    const prefix = screen.getByRole("textbox", { name: "Invoice prefix" });
    await user.clear(prefix);
    await user.type(prefix, "A/26");
    await user.click(screen.getByRole("switch", { name: "Quote / pro-forma: restart numbering each year" }));
    await user.click(screen.getByRole("button", { name: "Save series" }));

    expect(saveDocumentSeriesMock.mock.calls).toEqual([
      [{ kind: "invoice", prefix: "A/26", yearlyReset: false }, undefined],
      [{ kind: "quote", prefix: "QUO", yearlyReset: true }, 8],
    ]);
  });
});
