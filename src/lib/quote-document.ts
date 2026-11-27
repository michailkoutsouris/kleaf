// A quote as the document the owner hands the customer: saved as a PDF, sent
// as an email draft from their own mail app, or printed. The app sends
// nothing. Built once here, so the PDF and the printed sheet show the same
// business profile, customer, lines, totals and validity.
import { formatDate, formatNumber } from "@/lib/formats";
import { getLanguage, t } from "@/lib/i18n";
import type { QuoteRecord } from "@/lib/quotes-storage";
import { documentTitle, noticeText, type DocumentTitles } from "@/shared/business-documents";
import { formatMoney } from "@/shared/currency";
import { printedTaxes } from "@/shared/tax-engine";

/** The business profile's issuer details (businessProfile.getBusinessProfile); any may be blank. */
export type IssuerProfile = Partial<
  Record<"companyName" | "taxId" | "taxOffice" | "businessProfession" | "street" | "streetNumber" | "postalCode" | "city" | "region", string | null>
>;

export type QuoteDocument = {
  title: string;
  /** The validity notice it was issued with, as printed; empty for none. */
  notice: string;
  fileName: string;
  business: { name: string; details: string[] } | null;
  customer: { name: string; details: string[] } | null;
  facts: Array<[label: string, value: string]>;
  labels: { from: string; to: string; item: string; quantity: string; unitPrice: string; total: string };
  lines: Array<{ name: string; note: string; quantity: string; unitPrice: string; total: string }>;
  totals: Array<[label: string, value: string]>;
  total: [label: string, value: string];
  notes?: string;
  to: string;
  subject: string;
  body: string;
};

const joined = (parts: Array<string | null | undefined>, separator = " ") =>
  parts.map((part) => part?.trim()).filter(Boolean).join(separator);

/** "2026-12-24" → the computer's date format, for a business date with no time. */
const businessDay = (day: string) => formatDate(new Date(`${day}T00:00:00`));

/**
 * `titles` are the business file's document titles (settings `documentTitles`,
 * from its country preset): the quote's title is the one in the interface
 * language, the quote's language.
 */
export function quoteDocument(quote: QuoteRecord, profile?: IssuerProfile | null, titles?: DocumentTitles | null): QuoteDocument {
  const money = (value: number) => formatMoney(value, quote.currency);
  const number = quote.documentNumber ?? quote.id;
  const title = joined([documentTitle(titles, "quote", getLanguage()), number]);
  const name = profile?.companyName?.trim();
  const business = name
    ? {
        name,
        details: [
          joined([joined([profile?.street, profile?.streetNumber]), joined([profile?.postalCode, profile?.city]), profile?.region], ", "),
          joined([profile?.businessProfession]),
          profile?.taxId?.trim() ? `${t("Tax ID")} ${profile.taxId.trim()}` : "",
          profile?.taxOffice?.trim() ? `${t("Tax Office")} ${profile.taxOffice.trim()}` : "",
        ].filter(Boolean),
      }
    : null;
  const customerName = quote.customerName?.trim();
  const to = quote.customerEmail?.trim() ?? "";
  const validUntil = quote.validUntil ? businessDay(quote.validUntil) : null;
  const total = money(quote.total);
  const message = validUntil
    ? t("Please find attached our quote {{id}} for {{total}}, valid until {{date}}.")
        .replace("{{id}}", number)
        .replace("{{total}}", total)
        .replace("{{date}}", validUntil)
    : t("Please find attached our quote {{id}} for {{total}}.").replace("{{id}}", number).replace("{{total}}", total);

  return {
    title,
    notice: noticeText(quote.notice, getLanguage()),
    fileName: `${joined(title.replace(/[\\/:*?"<>|]/g, " ").split(/\s+/))}.pdf`,
    business,
    customer: customerName ? { name: customerName, details: to ? [to] : [] } : null,
    facts: (
      [
        [t("Issue date"), quote.issueDate ? businessDay(quote.issueDate) : null],
        [t("Valid until"), validUntil],
      ] as Array<[string, string | null]>
    ).filter((fact): fact is [string, string] => Boolean(fact[1])),
    labels: { from: t("From"), to: t("Customer"), item: t("Item"), quantity: t("Qty"), unitPrice: t("Unit price"), total: t("Total") },
    lines: (quote.items ?? []).map((item) => {
      const taxes = printedTaxes(item.taxes, getLanguage());
      return {
      name: item.name,
      note: joined(
        [
          item.notes,
          item.discountAmount ? `${t("Discount")} −${money(item.discountAmount)}` : null,
          taxes.label,
          ...taxes.notes,
        ],
        " · ",
      ),
      quantity: formatNumber(item.quantity),
      unitPrice: money(item.unitPrice),
      total: money(item.lineTotal),
      };
    }),
    totals: (
      [
        [t("Subtotal"), money(quote.subtotal)],
        [t("Discount"), quote.discountAmount ? `−${money(quote.discountAmount)}` : null],
        [t("VAT"), money(quote.vatAmount)],
      ] as Array<[string, string | null]>
    ).filter((row): row is [string, string] => Boolean(row[1])),
    total: [t("Total"), total],
    notes: quote.notes?.trim() || undefined,
    to,
    subject: joined([title, name], " · "),
    body: [...(customerName ? [t("Hello {{name}},").replace("{{name}}", customerName), ""] : []), message, ...(name ? ["", name] : [])].join("\n"),
  };
}
