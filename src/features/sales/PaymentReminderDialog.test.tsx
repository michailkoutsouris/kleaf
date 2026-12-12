import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PaymentReminderDialog } from "./PaymentReminderDialog";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

// The letter's PDF, as bytes enough to attach.
vi.mock("@/components/documents/DocumentPdf", () => ({
  renderDocumentPdf: async () => ({ arrayBuffer: async () => new ArrayBuffer(4) }),
}));
// The desktop shell's preload API, in place before lib/desktop reads it.
const emailDraft = vi.hoisted(() => {
  const emailDraft = vi.fn(async () => ({ status: 200, body: { saved: true } }));
  (globalThis as Record<string, unknown>).kleafDesktop = { emailDraft, onChanged: () => {}, setLanguage: () => {} };
  return emailDraft;
});

/** What receivables.getReminder returns: the facts the dialog words the letter from. */
const owed = { customerId: "CUS-ACME0001", customerName: "Acme", to: "ar@acme.example", owed: [{ currency: "GBP", amount: 550 }] };

/** The local service prepares the reminder. */
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  service = serveRpc({ "receivables.getReminder": owed });
});

/** The dialog with its reminder prepared; how many calls that took. */
async function renderDialog() {
  renderInApp(<PaymentReminderDialog customer={{ id: "CUS-ACME0001", name: "Acme" }} onClose={vi.fn()} />);
  await screen.findByText("Payment reminder: £550.00 outstanding");
  return service.calls().length;
}

describe("the payment reminder", () => {
  it("is worded in the document language from what the customer owes, and the app offers no way to send it", async () => {
    const user = userEvent.setup();
    await renderDialog();

    expect(service.calls()).toEqual(["receivables.getReminder"]);
    expect(service.sent("receivables.getReminder")).toEqual([{ customerId: "CUS-ACME0001" }]);
    expect(screen.getByText(/an outstanding balance of £550\.00\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /send/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Document language" }));
    // Every interface language, each by its own name (SPE-9).
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Ελληνικά", "English", "Deutsch", "Français", "Español", "Italiano",
    ]);
    await user.click(screen.getByRole("option", { name: "Ελληνικά" }));
    // Reworded in the window: the service is not asked again.
    expect(await screen.findByText(/^Υπενθύμιση πληρωμής: υπόλοιπο/)).toBeInTheDocument();
    expect(service.calls()).toEqual(["receivables.getReminder"]);
  });

  it("Email draft hands the owner's mail app a draft with recipient, subject, body and the letter's PDF, and requests nothing", async () => {
    const user = userEvent.setup();
    const asked = await renderDialog();

    await user.click(screen.getByRole("button", { name: "Email draft" }));
    await waitFor(() =>
      expect(emailDraft).toHaveBeenCalledWith({
        fileName: "Payment reminder £550.00 outstanding.pdf",
        to: "ar@acme.example",
        subject: "Payment reminder: £550.00 outstanding",
        body: expect.stringContaining("Dear Acme,"),
        data: expect.any(Uint8Array),
      }),
    );
    expect(service.calls()).toHaveLength(asked);
  });

  it("Print prints the letter alone through the print path", async () => {
    const user = userEvent.setup();
    const asked = await renderDialog();
    let printed = "";
    vi.spyOn(window, "print").mockImplementation(() => {
      const sheet = document.querySelector(".kleaf-print-only");
      printed = sheet?.parentElement === document.body ? (sheet.textContent ?? "") : "";
    });

    await user.click(screen.getByRole("button", { name: "Print" }));
    await waitFor(() => expect(printed).toContain("Payment reminder: £550.00 outstanding"));
    expect(printed).toContain("Dear Acme,");
    await waitFor(() => expect(document.querySelector(".kleaf-print-only")).toBeNull());
    expect(service.calls()).toHaveLength(asked);
  });
});
