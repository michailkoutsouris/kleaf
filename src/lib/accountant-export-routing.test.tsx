// The accountant export dialog: it reads accountant.getExport for the chosen
// period, and the separator and decimal mark the owner picks shape the files it
// writes. Each file is a browser-style download, which the desktop app saves
// through a native save dialog; nothing is sent.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountantExportDialog } from "@/components/invoicing/AccountantExportDialog";
import type { AccountantExport } from "@/lib/accountant-storage";
import { setFormatOverride } from "@/lib/formats";
import { setLanguage } from "@/lib/i18n";

const rpcQueryMock = vi.hoisted(() => vi.fn());
const rpcMutationMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rpc-client")>()),
  rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
  rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const EXPORT: AccountantExport = {
  salesRows: [
    {
      issueDate: "2026-05-04",
      documentNumber: "INV-00001",
      kind: "invoice",
      customerName: "Acme LLC",
      customerTaxId: "094014298",
      vatBreakdown: { "24": { net: 1234.56, vat: 296.29 } },
      netAmount: 1234.56,
      vatAmount: 296.29,
      grossAmount: 1530.85,
      currency: "EUR",
      fiscalDocuments: [],
    },
  ],
  expenseRows: [],
  taxSummary: [],
  shifts: [],
  hoursRows: [],
};

// jsdom lacks the pointer-capture methods Radix Select calls, and object URLs.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  });
});

const written: Array<{ filename: string; blob: Blob }> = [];

beforeEach(() => {
  setLanguage("en");
  written.length = 0;
  rpcQueryMock.mockReset().mockResolvedValue(EXPORT);
  rpcMutationMock.mockReset();
  let pending: Blob | null = null;
  vi.stubGlobal("URL", Object.assign(URL, {
    createObjectURL: (blob: Blob) => ((pending = blob), "blob:export"),
    revokeObjectURL: () => {},
  }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    written.push({ filename: this.download, blob: pending! });
  });
});

afterEach(() => {
  setFormatOverride(null);
  vi.restoreAllMocks();
});

// jsdom's Blob has no text(); FileReader drops the byte-order mark as it decodes.
const text = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });

const choose = async (user: ReturnType<typeof userEvent.setup>, field: string, option: string) => {
  await user.click(screen.getByRole("combobox", { name: field }));
  await user.click(screen.getByRole("option", { name: option }));
};

/** Picks `date` ("YYYY-MM-DD") in the calendar picker the label `field` names. */
const pickDate = async (user: ReturnType<typeof userEvent.setup>, field: RegExp, date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  await user.click(screen.getByRole("button", { name: field }));
  const grid = screen.getByRole("grid").parentElement!.parentElement!;
  await user.selectOptions(within(grid).getByRole("combobox", { name: "Choose the Year" }), String(year));
  await user.selectOptions(within(grid).getByRole("combobox", { name: "Choose the Month" }), String(month - 1));
  await user.click(within(screen.getByRole("grid")).getByRole("button", { name: new RegExp(`\\b${day}, ${year}`) }));
};

describe("the accountant export dialog", () => {
  it("reads the export for the chosen period and writes the files with the chosen separator and decimal mark", async () => {
    const user = userEvent.setup();
    render(<AccountantExportDialog open onClose={vi.fn()} />);

    await pickDate(user, /^From/, "2026-05-01");
    await pickDate(user, /^To/, "2026-05-31");
    await choose(user, "Column separator", "Semicolon (;)");
    await choose(user, "Decimal mark", "Comma (1234,56)");
    await user.click(screen.getByRole("button", { name: /download csvs/i }));

    await waitFor(() => expect(written).toHaveLength(3));
    expect(rpcQueryMock).toHaveBeenCalledWith("accountant.getExport", { from: "2026-05-01", to: "2026-05-31" });
    expect(written.map((f) => f.filename)).toEqual([
      "sales-2026-05-01_2026-05-31.csv",
      "expenses-2026-05-01_2026-05-31.csv",
      "tax-summary-2026-05-01_2026-05-31.csv",
    ]);
    const sales = (await text(written[0].blob)).split("\r\n");
    expect(sales[0]).toMatch(/^Date;Document;Kind;/);
    expect(sales[1]).toBe("2026-05-04;INV-00001;invoice;Acme LLC;094014298;1234,56;296,29;1234,56;296,29;1530,85;EUR;;;");
    // Nothing is sent: the dialog has no email field and makes no mutation.
    expect(screen.queryByRole("textbox", { name: /email/i })).not.toBeInTheDocument();
    expect(rpcMutationMock).not.toHaveBeenCalled();
  });

  it("starts with the separator and decimal mark of the computer's number format", async () => {
    setFormatOverride("el-GR");
    const user = userEvent.setup();
    render(<AccountantExportDialog open onClose={vi.fn()} />);

    expect(screen.getByRole("combobox", { name: "Column separator" })).toHaveTextContent("Semicolon (;)");
    expect(screen.getByRole("combobox", { name: "Decimal mark" })).toHaveTextContent("Comma (1234,56)");
    await choose(user, "Column separator", "Comma (,)");
    await choose(user, "Decimal mark", "Dot (1234.56)");
    await user.click(screen.getByRole("button", { name: /download csvs/i }));

    await waitFor(() => expect(written).toHaveLength(3));
    expect((await text(written[0].blob)).split("\r\n")[1]).toBe(
      "2026-05-04,INV-00001,invoice,Acme LLC,094014298,1234.56,296.29,1234.56,296.29,1530.85,EUR,,,",
    );
  });
});
