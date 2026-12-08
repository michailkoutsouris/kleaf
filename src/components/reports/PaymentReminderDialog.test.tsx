import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { PaymentReminderDialog } from "@/components/reports/PaymentReminderDialog";

// jsdom lacks the pointer-capture methods Radix Select calls.
beforeAll(() => {
  Object.assign(Element.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  });
});

const useRpcQueryMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
// The letter's PDF, as bytes enough to attach.
vi.mock("@/components/documents/DocumentPdf", () => ({
  renderDocumentPdf: async () => ({ arrayBuffer: async () => new ArrayBuffer(4) }),
}));
const emailDraft = vi.hoisted(() => vi.fn(async () => ({ status: 200, body: { saved: true } })));
vi.mock("@/lib/desktop", async (importOriginal) => ({ ...(await importOriginal<object>()), desktop: { emailDraft } }));

/** What receivables.getReminder prepares, in the language asked for. */
function prepared(_name: string, args: { customerId: string; language: "el" | "en" }) {
  const greek = args.language === "el";
  return {
    data: {
      customerId: args.customerId,
      customerName: "Acme",
      to: "ar@acme.example",
      outstanding: 550,
      currency: "GBP",
      language: args.language,
      subject: greek ? "Υπενθύμιση πληρωμής: υπόλοιπο 550,00 £" : "Payment reminder: £550.00 outstanding",
      body: greek ? "Αγαπητέ/ή Acme,\n\nΑνεξόφλητο υπόλοιπο 550,00 £." : "Dear Acme,\n\nAn outstanding balance of £550.00.",
    },
    isPending: false,
  };
}

function renderDialog() {
  useRpcQueryMock.mockImplementation(prepared);
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  emailDraft.mockClear();
  render(<PaymentReminderDialog customer={{ id: "CUS-ACME0001", name: "Acme" }} onClose={vi.fn()} />);
  return { fetchSpy };
}

describe("the payment reminder", () => {
  it("is prepared by the reminder read in the document language, and the app offers no way to send it", async () => {
    const user = userEvent.setup();
    renderDialog();

    expect(useRpcQueryMock).toHaveBeenLastCalledWith("receivables.getReminder", { customerId: "CUS-ACME0001", language: "en" });
    expect(screen.getByText("Payment reminder: £550.00 outstanding")).toBeInTheDocument();
    expect(screen.getByText(/An outstanding balance of £550\.00\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /send/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Document language" }));
    // Every interface language, each by its own name (SPE-9).
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Ελληνικά", "English", "Deutsch", "Français", "Español", "Italiano",
    ]);
    await user.click(screen.getByRole("option", { name: "Ελληνικά" }));
    expect(useRpcQueryMock).toHaveBeenLastCalledWith("receivables.getReminder", { customerId: "CUS-ACME0001", language: "el" });
    expect(screen.getByText("Υπενθύμιση πληρωμής: υπόλοιπο 550,00 £")).toBeInTheDocument();
  });

  it("Email draft hands the owner's mail app a draft with recipient, subject, body and the letter's PDF, and requests nothing", async () => {
    const user = userEvent.setup();
    const { fetchSpy } = renderDialog();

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
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("Print prints the letter alone through the print path", async () => {
    const user = userEvent.setup();
    const { fetchSpy } = renderDialog();
    let printed = "";
    vi.spyOn(window, "print").mockImplementation(() => {
      const sheet = document.querySelector(".kleaf-print-only");
      printed = sheet?.parentElement === document.body ? (sheet.textContent ?? "") : "";
    });

    await user.click(screen.getByRole("button", { name: "Print" }));
    await waitFor(() => expect(printed).toContain("Payment reminder: £550.00 outstanding"));
    expect(printed).toContain("Dear Acme,");
    await waitFor(() => expect(document.querySelector(".kleaf-print-only")).toBeNull());
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
