import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";
import type { RpcResult } from "@/lib/rpc-api";
import { StatementDialog } from "./StatementDialog";
import { statementDocument } from "./statement-document";

type Statement = RpcResult<"receivables.getStatement">;
type Entry = Statement["accounts"][number]["entries"][number];

const entry = (fields: Partial<Entry>): Entry => ({ kind: "sale", date: "2026-02-05", amount: 100, currency: "EUR", saleId: "SAL-1", documentNumber: null, dueDate: null, paymentMethod: null, reference: null, balance: 0, ...fields });
const statement: Statement = {
  customer: { name: "Acme", customerType: "business", contactName: undefined, taxId: "GB1", taxOffice: undefined, address: "1 High Street", city: "London", postalCode: "N1", region: undefined, country: "GBR", email: "ar@acme.example", phone: undefined },
  from: "2026-01-01",
  to: "2026-12-24",
  accounts: [
    {
      currency: "EUR", opening: 200, charged: 200, credited: 350, closing: 50,
      entries: [
        entry({ documentNumber: "INV-00007", dueDate: "2026-03-05", balance: 300 }),
        entry({ kind: "payment", amount: -250, paymentMethod: "transfer", reference: "TR-1", balance: 50 }),
        entry({ kind: "return", date: "2026-02-20", amount: -100, documentNumber: "CRN-00002", balance: -50 }),
        entry({ kind: "refund", date: "2026-02-20", amount: 100, paymentMethod: "cash", balance: 50 }),
      ],
    },
    { currency: "USD", opening: 0, charged: 30, credited: 0, closing: 30, entries: [entry({ currency: "USD", amount: 30, balance: 30 })] },
  ],
};

let service: ReturnType<typeof serveRpc>;
let answer: Statement;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z"), toFake: ["Date"] });
  answer = statement;
  service = serveRpc({
    "receivables.getStatement": () => answer,
    "businessProfile.getBusinessProfile": { companyName: "Kleaf Shop", taxId: "EL9", address: "Ermou 1", city: "Athens", postalCode: "10563" },
  } as never);
});
afterEach(() => void vi.useRealTimers());

const open = (currency?: string) => renderInApp(<StatementDialog customer={{ id: "CUS-1", name: "Acme" }} currency={currency} onClose={() => {}} />, { business: { currency: "EUR", documentLanguage: "en", documentLocale: "en-GB" } as never });
const asked = () => service.sent("receivables.getStatement").at(-1);

describe("the statement dialog", () => {
  it("shows the year's account as it prints, asks for the period picked, and never adds two currencies", async () => {
    const user = userEvent.setup();
    open();
    const sheet = await screen.findByRole("article", { name: "Statement of account" });
    expect(asked()).toEqual({ customerId: "CUS-1", from: "2026-01-01", to: "2026-12-24" });
    expect(sheet).toHaveTextContent(/Invoice|Sale INV-00007/);
    expect(sheet).toHaveTextContent("Amount due€50.00");

    // A period ends today, not at the end of the year or the month.
    expect(screen.getByRole("button", { name: "This year" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "This month" }));
    await waitFor(() => expect(asked()).toEqual({ customerId: "CUS-1", from: "2026-12-01", to: "2026-12-24" }));
    await user.click(screen.getByRole("button", { name: "Last month" }));
    await waitFor(() => expect(asked()).toEqual({ customerId: "CUS-1", from: "2026-11-01", to: "2026-11-30" }));
    await user.click(screen.getByRole("button", { name: "All time" }));
    await waitFor(() => expect(asked()).toEqual({ customerId: "CUS-1" }));

    await user.click(screen.getByRole("combobox", { name: "Currency" }));
    await user.click(screen.getByRole("option", { name: "USD" }));
    expect(await screen.findByRole("article")).toHaveTextContent("Amount dueUS$30.00");
    await user.click(screen.getByRole("combobox", { name: "Document language" }));
    await user.click(screen.getByRole("option", { name: "Deutsch" }));
    expect(within(await screen.findByRole("article", { name: "Kontoauszug" })).getByText("Offener Betrag")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /send/i })).not.toBeInTheDocument();
  });

  it("opens with the account it was asked for", async () => {
    open("USD");
    expect(await screen.findByRole("article")).toHaveTextContent("Amount dueUS$30.00");
  });

  it("opens with an account that owes something rather than a settled one", async () => {
    answer = { ...statement, accounts: [{ ...statement.accounts[0]!, closing: 0 }, statement.accounts[1]!] };
    open();
    expect(await screen.findByRole("article")).toHaveTextContent("Amount dueUS$30.00");
  });

  it("says so when there is nothing to list, and offers nothing to print", async () => {
    answer = { ...statement, accounts: [] };
    open();
    expect(await screen.findByText("Nothing was sold, paid or owed in this period.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save PDF" })).not.toBeInTheDocument();
  });
});

describe("a printed statement", () => {
  const print = (account = statement.accounts[0]!, today = "2026-12-24") =>
    statementDocument(statement, account, { profile: { companyName: "Kleaf Shop" }, bank: { iban: "GR16", beneficiary: "Kleaf Shop", bic: null }, language: "en", locale: "en-GB", today });

  it("words each entry, puts its amount in its own column with the balance after it, and carries no number or notice", () => {
    const sheet = print();
    expect(sheet.columns).toEqual({ date: "Date", item: "Description", amounts: ["Charged", "Credited", "Balance"] });
    expect(sheet.lines.map(({ date, name, notes, amounts }) => [date, name, notes.join(), ...(amounts ?? [])])).toEqual([
      ["01/01/2026", "Opening balance", "", "", "", "200.00"],
      ["05/02/2026", "Sale INV-00007", "due 05/03/2026", "100.00", "", "300.00"],
      ["05/02/2026", "Payment", "Bank transfer · TR-1", "", "250.00", "50.00"],
      ["20/02/2026", "Return CRN-00002", "", "", "100.00", "-50.00"],
      ["20/02/2026", "Paid back", "Cash", "100.00", "", "50.00"],
    ]);
    expect(sheet).toMatchObject({ notice: "", total: ["Amount due", "€50.00"], fileName: "Statement of account Acme 2026-01-01 2026-12-24.pdf", to: "ar@acme.example", subject: "Statement of account · Kleaf Shop" });
    expect(sheet.body).toContain("from 01/01/2026 to 24/12/2026. The balance on 24/12/2026 is €50.00.");
  });

  it("asks for a transfer only while something is owed, and says when the balance is the customer's", () => {
    expect(print().details).toEqual([["IBAN", "GR16"], ["Beneficiary", "Kleaf Shop"]]);
    const paid = print({ ...statement.accounts[0]!, closing: -20 });
    expect(paid.details).toEqual([]);
    expect(paid.total).toEqual(["In your favour", "€20.00"]);
    expect(paid.body).toContain("The balance on 24/12/2026 is €20.00 in your favour.");
  });

  it("asks for no money when the account stops before today: it may be paid by now", () => {
    const earlier = print(undefined, "2026-12-25");
    expect(earlier.total).toEqual(["Balance on 24/12/2026", "€50.00"]);
    expect(earlier.details).toEqual([]);
  });

  it("prints nothing paid as zero, without a minus", () => {
    expect(print({ ...statement.accounts[0]!, credited: 0 }).totals).toEqual([["Opening balance", "€200.00"], ["Charged", "€200.00"], ["Credited", "€0.00"]]);
  });
});
