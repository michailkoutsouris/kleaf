import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PaymentReminderDialog } from "./PaymentReminderDialog";
import { queryClient } from "@/lib/query-client";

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

/** What receivables.getReminder prepares, in the language asked for. */
function prepared(args: { customerId: string; language: "el" | "en" }) {
  const greek = args.language === "el";
  return {
    customerId: args.customerId,
    customerName: "Acme",
    to: "ar@acme.example",
    owed: [{ currency: "GBP", amount: 550 }],
    language: args.language,
    subject: greek ? "Υπενθύμιση πληρωμής: υπόλοιπο 550,00 £" : "Payment reminder: £550.00 outstanding",
    body: greek ? "Αγαπητέ/ή Acme,\n\nΑνεξόφλητο υπόλοιπο 550,00 £." : "Dear Acme,\n\nAn outstanding balance of £550.00.",
  };
}

/** The local service prepares the reminder; every request is kept in `sent`. */
let sent: Array<{ url: string; args: { customerId: string; language: "el" | "en" } }> = [];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const args = JSON.parse(String(init.body));
      sent.push({ url, args });
      return Response.json(url.endsWith("/receivables.getReminder") ? prepared(args) : null);
    }),
  );
});
afterEach(() => queryClient.clear());

/** The dialog with its reminder prepared. */
async function renderDialog() {
  render(
    <QueryClientProvider client={queryClient}>
      <PaymentReminderDialog customer={{ id: "CUS-ACME0001", name: "Acme" }} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  await screen.findByText("Payment reminder: £550.00 outstanding");
  return sent.length;
}

describe("the payment reminder", () => {
  it("is prepared by the reminder read in the document language, and the app offers no way to send it", async () => {
    const user = userEvent.setup();
    await renderDialog();

    expect(sent).toEqual([{ url: "/api/rpc/receivables.getReminder", args: { customerId: "CUS-ACME0001", language: "en" } }]);
    expect(screen.getByText(/An outstanding balance of £550\.00\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /send/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Document language" }));
    // Every interface language, each by its own name (SPE-9).
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Ελληνικά", "English", "Deutsch", "Français", "Español", "Italiano",
    ]);
    await user.click(screen.getByRole("option", { name: "Ελληνικά" }));
    expect(await screen.findByText("Υπενθύμιση πληρωμής: υπόλοιπο 550,00 £")).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ url: "/api/rpc/receivables.getReminder", args: { customerId: "CUS-ACME0001", language: "el" } });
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
        body: "Dear Acme,\n\nAn outstanding balance of £550.00.",
        data: expect.any(Uint8Array),
      }),
    );
    expect(sent).toHaveLength(asked);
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
    expect(sent).toHaveLength(asked);
  });
});
