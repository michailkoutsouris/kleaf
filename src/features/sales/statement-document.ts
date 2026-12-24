// A customer's statement as a printed sheet (see printed-document.ts): their sales, returns and
// payments between two days with the balance after each, in the chosen document language and the
// business's format. One currency a sheet: amounts in two are never added. It is no tax document:
// it has no number and carries no validity notice.
import { formatAddress } from "@/shared/address";
import { buildIssuerSnapshot, type IssuerProfile } from "@/shared/business-documents";
import type { CurrencyStatement } from "@/shared/customer-statement";
import { formatDocumentAmount, formatDocumentDate, formatDocumentMoney } from "@/shared/document-format";
import { documentWording } from "@/shared/document-wording";
import { fileName } from "@/shared/file-name";
import type { Language } from "@/shared/i18n-core";
import { joined, presentRows, type DocumentParty, type SheetDocument } from "@/lib/printed-document";
import type { RpcResult } from "@/lib/rpc-api";

type Statement = RpcResult<"receivables.getStatement">;

/** The business's bank account, printed while something is owed today. */
interface BankAccount {
  iban?: string | null;
  beneficiary?: string | null;
  bic?: string | null;
}

export function statementDocument(
  { customer, from, to }: Statement,
  account: CurrencyStatement,
  { profile, bank, language, locale, today }: { profile: IssuerProfile | null | undefined; bank: BankAccount | null | undefined; language: Language; /** Business.documentLocale */ locale: string; /** The business day. */ today: string },
): SheetDocument {
  const { labels, paymentMethods, template, email, statement: wording } = documentWording(language);
  const money = (value: number) => formatDocumentMoney(value, account.currency, locale);
  // The facts name the currency, and three columns of codes leave a long balance no room.
  const figure = (value: number) => formatDocumentAmount(value, account.currency, locale);
  const day = (date: string) => formatDocumentDate(date, locale);
  const issuer = buildIssuerSnapshot(profile ?? {}, undefined);
  const party = (title: string, who: typeof issuer | Statement["customer"], lines: string[] = []): DocumentParty => ({
    title,
    name: who.name || "—",
    lines: [formatAddress({ address: who.address, postalCode: who.postalCode, city: who.city, region: who.region }), ...lines].filter(Boolean),
    details: presentRows([
      [labels.taxId, who.taxId],
      [labels.taxOffice, who.taxOffice],
    ]),
  });
  const inFavour = account.closing < 0;
  const balance = money(Math.abs(account.closing));
  // Only an account up to today asks for money: what was owed as an earlier day ended may be paid by now.
  const current = to >= today;
  const title = `${wording.title} ${joined([customer.name, `${from} ${to}`], " ")}`;

  return {
    layout: "sheet",
    title: wording.title,
    author: issuer.name || undefined,
    notice: "",
    facts: presentRows([
      [wording.from, day(from)],
      [wording.to, day(to)],
      [labels.currency, account.currency],
    ]),
    parties: [party(labels.issuer, issuer), party(labels.customer, customer, customer.email ? [customer.email] : [])],
    columns: { date: wording.date, item: wording.description, amounts: [wording.charged, wording.credited, wording.balance] },
    lines: [
      { date: day(from), name: wording.opening, notes: [], amounts: ["", "", figure(account.opening)] },
      ...account.entries.map((entry) => ({
        date: day(entry.date),
        name: joined([wording.kinds[entry.kind], entry.documentNumber ?? (entry.kind === "sale" ? entry.saleId : null)]),
        notes: [joined([entry.paymentMethod && paymentMethods[entry.paymentMethod], entry.reference, entry.dueDate && wording.dueOn(day(entry.dueDate))], " · ")].filter(Boolean),
        amounts: [entry.amount > 0 ? figure(entry.amount) : "", entry.amount < 0 ? figure(-entry.amount) : "", figure(entry.balance)],
      })),
    ],
    details: current && account.closing > 0 && bank?.iban ? presentRows([["IBAN", bank.iban], [template.beneficiary, bank.beneficiary], ["BIC", bank.bic]]) : [],
    totals: [
      [wording.opening, money(account.opening)],
      [wording.charged, money(account.charged)],
      [wording.credited, money(-account.credited)],
    ],
    total: [inFavour ? wording.inFavour : current ? wording.due : wording.balanceOn(day(to)), balance],
    fileName: fileName(title, "pdf"),
    to: customer.email ?? "",
    subject: joined([wording.title, issuer.name], " · "),
    body: [email.greeting(customer.name), "", wording.body(day(from), day(to), inFavour ? wording.amountInFavour(balance) : balance), ...(issuer.name ? ["", issuer.name] : [])].join("\n"),
  };
}
