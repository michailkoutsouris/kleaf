// The recorded fiscal documents of a sale or business document: listed with
// "entered by you, not verified" in every UI language, recorded and edited
// through the storage functions. No wording claims the tax authority confirmed
// anything.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";

import { FiscalDocumentsDialog } from "@/components/fiscal-documents/FiscalDocumentsDialog";
import { LANGUAGES, setLanguage, t, type Language } from "@/lib/i18n";
import type { FiscalDocumentRecord } from "@/lib/fiscal-documents-storage";

// jsdom lacks the pointer-capture methods Radix Select calls.
beforeAll(() => {
  Object.assign(Element.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    scrollIntoView: () => {},
  });
});

const useRpcQueryMock = vi.hoisted(() => vi.fn());
const saveMock = vi.hoisted(() => vi.fn());
const deleteMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/fiscal-documents-storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/fiscal-documents-storage")>()),
  saveFiscalDocument: (...args: unknown[]) => saveMock(...args),
  deleteFiscalDocument: (...args: unknown[]) => deleteMock(...args),
}));

const record = (id: string, channel: FiscalDocumentRecord["channel"], documentNumber: string, authorityMark: string): FiscalDocumentRecord => ({
  id,
  channel,
  documentNumber,
  authorityMark,
  saleId: "SAL-AAAA1111",
  invoiceId: null,
  version: 1,
  createdAt: 1,
  updatedAt: 1,
});

const RECORDED = [
  record("FDC-AAAA1111", "authority_app", "ΑΛΠ-1042", "400001234567890"),
  record("FDC-BBBB2222", "fiscal_device", "Z-0007/118", "400001234567891"),
];

function renderDialog(records: FiscalDocumentRecord[] = RECORDED) {
  useRpcQueryMock.mockReturnValue({ data: records, isPending: false });
  render(<FiscalDocumentsDialog open target={{ saleId: "SAL-AAAA1111" }} subject="SAL-AAAA1111" onClose={vi.fn()} />);
  return screen.getByRole("dialog");
}

afterEach(() => {
  setLanguage("en");
  saveMock.mockReset();
  deleteMock.mockReset();
});

describe("recorded fiscal documents", () => {
  it.each(Object.keys(LANGUAGES) as Language[])("label every one entered by you, not verified (%s)", (language) => {
    setLanguage(language);
    const dialog = renderDialog();

    expect(useRpcQueryMock).toHaveBeenCalledWith("fiscalDocuments.listFiscalDocuments", { saleId: "SAL-AAAA1111" }, expect.anything());
    const label = t("Entered by you, not verified");
    if (language !== "en") expect(label).not.toBe("Entered by you, not verified");
    for (const { documentNumber, authorityMark } of RECORDED) {
      const row = within(dialog).getByText(documentNumber).closest("tr")!;
      expect(within(row).getByText(authorityMark)).toBeInTheDocument();
      expect(within(row).getByText(label)).toBeInTheDocument();
    }
  });

  it("never says the tax authority confirmed, registered or verified one", () => {
    const dialog = renderDialog();

    expect(dialog.textContent).not.toMatch(/confirmed|registered|transmitted|(?<!not )verified/i);
  });

  it("record one against the sale it covers", async () => {
    const user = userEvent.setup();
    saveMock.mockResolvedValue(RECORDED[0]);
    const dialog = renderDialog([]);

    expect(within(dialog).getByText("No fiscal documents recorded yet.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("combobox", { name: "Channel" }));
    await user.click(screen.getByRole("option", { name: "Provider" }));
    await user.type(within(dialog).getByLabelText("Document number"), "INV-PRV-88");
    await user.type(within(dialog).getByLabelText("Authority mark"), "400009999999999");
    await user.click(within(dialog).getByRole("button", { name: "Record fiscal document" }));

    expect(saveMock).toHaveBeenCalledWith({
      channel: "provider",
      documentNumber: "INV-PRV-88",
      authorityMark: "400009999999999",
      saleId: "SAL-AAAA1111",
    });
  });

  it("edit one as it was saved, and delete one", async () => {
    const user = userEvent.setup();
    saveMock.mockResolvedValue(RECORDED[1]);
    deleteMock.mockResolvedValue({ success: true });
    const dialog = renderDialog();

    const row = within(dialog).getByText("Z-0007/118").closest("tr")!;
    await user.click(within(row).getByRole("button", { name: "Edit fiscal document" }));
    const mark = within(dialog).getByLabelText("Authority mark");
    await user.clear(mark);
    await user.type(mark, "400001234567899");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(saveMock).toHaveBeenCalledWith({
      id: "FDC-BBBB2222",
      expectedVersion: 1,
      channel: "fiscal_device",
      documentNumber: "Z-0007/118",
      authorityMark: "400001234567899",
    });

    // Deleting asks first.
    await user.click(within(within(dialog).getByText("ΑΛΠ-1042").closest("tr")!).getByRole("button", { name: "Delete fiscal document" }));
    expect(deleteMock).not.toHaveBeenCalled();
    await holdToConfirm(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Hold to delete" }));
    expect(deleteMock).toHaveBeenCalledWith("FDC-AAAA1111");
  });

  it("says which required field is missing, under it, and saves nothing", async () => {
    const user = userEvent.setup();
    saveMock.mockClear();
    const dialog = renderDialog();

    await user.click(within(dialog).getByRole("button", { name: "Record fiscal document" }));

    expect(within(dialog).getByText("Document number is required")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Document number")).toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).getByLabelText("Document number")).toHaveFocus();
    expect(saveMock).not.toHaveBeenCalled();
  });
});
