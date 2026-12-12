// The recorded fiscal documents of a sale or business document: listed with
// "entered by you, not verified" in every UI language, recorded and edited
// through the storage functions. No wording claims the tax authority confirmed
// anything.
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";

import { FiscalDocumentsDialog } from "./FiscalDocumentsDialog";
import { LANGUAGES, setLanguage, t, type Language } from "@/lib/i18n";
import { queryClient } from "@/lib/query-client";
import type { FiscalDocumentRecord } from "./fiscal-documents-storage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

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

/** The local service, holding `records` for the sale SAL-AAAA1111. */
function serve(records: FiscalDocumentRecord[]) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const args = JSON.parse(String(init?.body ?? "{}"));
    if (url.endsWith("fiscalDocuments.listFiscalDocuments")) return Response.json(args.saleId === "SAL-AAAA1111" ? records : []);
    if (url.endsWith("fiscalDocuments.upsertFiscalDocument")) return Response.json({ ...records[0], ...args });
    if (url.endsWith("fiscalDocuments.deleteFiscalDocument")) return Response.json({ success: true });
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  // What the dialog sent to an RPC, without the fresh clientMutationId each write carries.
  return (rpc: string) =>
    fetchMock.mock.calls
      .filter(([url]) => url === `/api/rpc/${rpc}`)
      .map(([, init]) => {
        const { clientMutationId: _cmid, ...args } = JSON.parse(String(init?.body));
        return args;
      });
}

/** The dialog for the sale, once its recorded documents have loaded. */
async function renderDialog(records: FiscalDocumentRecord[] = RECORDED) {
  const sent = serve(records);
  render(
    <QueryClientProvider client={queryClient}>
      <FiscalDocumentsDialog open target={{ saleId: "SAL-AAAA1111" }} subject="SAL-AAAA1111" onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  const dialog = screen.getByRole("dialog");
  await within(dialog).findByText(records[0]?.documentNumber ?? "No fiscal documents recorded yet.");
  return { dialog, sent };
}

afterEach(() => queryClient.clear());

describe("recorded fiscal documents", () => {
  it.each(Object.keys(LANGUAGES) as Language[])("label every one entered by you, not verified (%s)", async (language) => {
    setLanguage(language);
    const { dialog } = await renderDialog();

    const label = t("Entered by you, not verified");
    if (language !== "en") expect(label).not.toBe("Entered by you, not verified");
    for (const { documentNumber, authorityMark } of RECORDED) {
      const row = within(dialog).getByRole("row", { name: new RegExp(documentNumber) });
      expect(within(row).getByText(authorityMark)).toBeInTheDocument();
      expect(within(row).getByText(label)).toBeInTheDocument();
    }
  });

  it("never says the tax authority confirmed, registered or verified one", async () => {
    const { dialog } = await renderDialog();

    expect(dialog.textContent).not.toMatch(/confirmed|registered|transmitted|(?<!not )verified/i);
  });

  it("record one against the sale it covers", async () => {
    const user = userEvent.setup();
    const { dialog, sent } = await renderDialog([]);

    expect(within(dialog).getByText("No fiscal documents recorded yet.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("combobox", { name: "Channel" }));
    await user.click(screen.getByRole("option", { name: "Provider" }));
    await user.type(within(dialog).getByLabelText(/Document number/), "INV-PRV-88");
    await user.type(within(dialog).getByLabelText(/Authority mark/), "400009999999999");
    await user.click(within(dialog).getByRole("button", { name: "Record fiscal document" }));

    await waitFor(() => expect(sent("fiscalDocuments.upsertFiscalDocument")).toHaveLength(1));
    expect(sent("fiscalDocuments.upsertFiscalDocument")[0]).toEqual({
      channel: "provider",
      documentNumber: "INV-PRV-88",
      authorityMark: "400009999999999",
      saleId: "SAL-AAAA1111",
    });
  });

  it("edit one as it was saved, and delete one", async () => {
    const user = userEvent.setup();
    const { dialog, sent } = await renderDialog();

    const row = within(dialog).getByRole("row", { name: /Z-0007\/118/ });
    await user.click(within(row).getByRole("button", { name: "Edit fiscal document" }));
    const mark = within(dialog).getByLabelText(/Authority mark/);
    await user.clear(mark);
    await user.type(mark, "400001234567899");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sent("fiscalDocuments.upsertFiscalDocument")).toHaveLength(1));
    expect(sent("fiscalDocuments.upsertFiscalDocument")[0]).toEqual({
      id: "FDC-BBBB2222",
      expectedVersion: 1,
      channel: "fiscal_device",
      documentNumber: "Z-0007/118",
      authorityMark: "400001234567899",
    });

    // Deleting asks first.
    await user.click(within(within(dialog).getByRole("row", { name: /ΑΛΠ-1042/ })).getByRole("button", { name: "Delete fiscal document" }));
    expect(sent("fiscalDocuments.deleteFiscalDocument")).toEqual([]);
    await holdToConfirm(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Hold to delete" }));
    await waitFor(() => expect(sent("fiscalDocuments.deleteFiscalDocument")).toEqual([{ id: "FDC-AAAA1111" }]));
  });

  it("says which required field is missing, under it, and saves nothing", async () => {
    const user = userEvent.setup();
    const { dialog, sent } = await renderDialog();

    await user.click(within(dialog).getByRole("button", { name: "Record fiscal document" }));

    expect(within(dialog).getByText("Document number is required")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Document number/)).toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).getByLabelText(/Document number/)).toHaveFocus();
    expect(sent("fiscalDocuments.upsertFiscalDocument")).toEqual([]);
  });
});
