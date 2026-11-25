// A quote as the document the owner hands the customer: saved as a PDF, sent
// as an email draft from their own mail app, or printed. The app sends
// nothing. Built once here, so the PDF and the printed sheet show the same
// business profile, customer, lines, totals and validity.
import { formatDate, formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { QuoteRecord } from "@/lib/quotes-storage";
import { formatMoney } from "@/shared/currency";

/** The business profile's issuer details (businessProfile.getBusinessProfile); any may be blank. */
export type IssuerProfile = Partial<
  Record<"companyName" | "taxId" | "taxOffice" | "businessProfession" | "street" | "streetNumber" | "postalCode" | "city" | "region", string | null>
>;

export type QuoteDocument = {
  title: string;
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

export function quoteDocument(quote: QuoteRecord, profile?: IssuerProfile | null): QuoteDocument {
  const money = (value: number) => formatMoney(value, quote.currency);
  const title = `${t("Quote")} ${quote.id}`;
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
        .replace("{{id}}", quote.id)
        .replace("{{total}}", total)
        .replace("{{date}}", validUntil)
    : t("Please find attached our quote {{id}} for {{total}}.").replace("{{id}}", quote.id).replace("{{total}}", total);

  return {
    title,
    fileName: `${title}.pdf`,
    business,
    customer: customerName ? { name: customerName, details: to ? [to] : [] } : null,
    facts: (
      [
        [t("Issue date"), quote.issueDate ? businessDay(quote.issueDate) : null],
        [t("Valid until"), validUntil],
      ] as Array<[string, string | null]>
    ).filter((fact): fact is [string, string] => Boolean(fact[1])),
    labels: { from: t("From"), to: t("Customer"), item: t("Item"), quantity: t("Qty"), unitPrice: t("Unit price"), total: t("Total") },
    lines: (quote.items ?? []).map((item) => ({
      name: item.name,
      note: joined(
        [
          item.notes,
          item.discountAmount ? `${t("Discount")} −${money(item.discountAmount)}` : null,
          `${t("VAT")} ${formatNumber(item.vatRate)}%`,
        ],
        " · ",
      ),
      quantity: formatNumber(item.quantity),
      unitPrice: money(item.unitPrice),
      total: money(item.lineTotal),
    })),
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
