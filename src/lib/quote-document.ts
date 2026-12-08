// A quote as the document the owner hands the customer (see
// printed-document.ts): the business profile, customer, lines, totals and
// validity, in the quote's language and currency.
import { formatDate, formatNumber } from "@/lib/formats";
import { getLanguage } from "@/lib/i18n";
import { joined, pdfFileName, presentRows, type SheetDocument } from "@/lib/printed-document";
import type { QuoteRecord } from "@/lib/quotes-storage";
import { documentTitle, noticeText, type DocumentTitles } from "@/shared/business-documents";
import { documentLanguage, documentWording } from "@/shared/document-wording";
import { formatMoney } from "@/shared/currency";
import { printedTaxes } from "@/shared/tax-engine";

/** The business profile's issuer details (businessProfile.getBusinessProfile); any may be blank. */
export type IssuerProfile = Partial<
  Record<"companyName" | "taxId" | "taxOffice" | "businessProfession" | "street" | "streetNumber" | "postalCode" | "city" | "region", string | null>
>;

/** Its number in the quote series, or its id while it has none. */
export const quoteDisplayNumber = (quote: Pick<QuoteRecord, "documentNumber" | "id">) => quote.documentNumber ?? quote.id;

/** "2026-12-24" → the computer's date format, for a business date with no time. */
const businessDay = (day: string) => formatDate(new Date(`${day}T00:00:00`));

/**
 * `titles` are the business file's document titles (settings `documentTitles`,
 * from its country preset): the quote's title is the one in the quote's language.
 */
export function quoteDocument(quote: QuoteRecord, profile?: IssuerProfile | null, titles?: DocumentTitles | null): SheetDocument {
  const money = (value: number) => formatMoney(value, quote.currency);
  const number = quoteDisplayNumber(quote);
  // The quote is written in its own language, whatever the interface's.
  const language = documentLanguage(quote.language, getLanguage());
  const wording = documentWording(language);
  const { labels, template } = wording;
  const title = joined([documentTitle(titles, "quote", language), number]);
  const name = profile?.companyName?.trim() ?? "";
  const customerName = quote.customerName?.trim() ?? "";
  const to = quote.customerEmail?.trim() ?? "";
  const validUntil = quote.validUntil ? businessDay(quote.validUntil) : null;
  const total = money(quote.total);
  const message = wording.email.quote(number, total, validUntil);

  return {
    layout: "sheet",
    title,
    author: name || "kleaf",
    notice: noticeText(quote.notice, language),
    facts: presentRows([
      [labels.issueDate, quote.issueDate && businessDay(quote.issueDate)],
      [template.validUntil, validUntil],
    ]),
    parties: [
      {
        title: labels.issuer,
        name: name || "—",
        lines: [joined([joined([profile?.street, profile?.streetNumber]), joined([profile?.postalCode, profile?.city]), profile?.region], ", ")].filter(Boolean),
        details: name
          ? presentRows([
              [labels.profession, profile?.businessProfession?.trim()],
              [labels.taxId, profile?.taxId?.trim()],
              [labels.taxOffice, profile?.taxOffice?.trim()],
            ])
          : [],
      },
      { title: labels.customer, name: customerName || "—", lines: customerName && to ? [to] : [], details: [] },
    ],
    columns: { item: template.item, quantity: labels.quantity, unitPrice: labels.unitPrice, total: template.total },
    lines: (quote.items ?? []).map((item) => {
      const taxes = printedTaxes(item.taxes, language);
      const note = joined(
        [item.notes, item.discountAmount ? `${labels.discount} −${money(item.discountAmount)}` : null, taxes.label, ...taxes.notes],
        " · ",
      );
      return {
        name: item.name,
        notes: note ? [note] : [],
        quantity: formatNumber(item.quantity),
        unitPrice: money(item.unitPrice),
        total: money(item.lineTotal),
      };
    }),
    details: [],
    notes: quote.notes?.trim() || undefined,
    totals: presentRows([
      [labels.subtotal, money(quote.subtotal)],
      [labels.discount, quote.discountAmount ? `−${money(quote.discountAmount)}` : null],
      [labels.totalVat, money(quote.vatAmount)],
    ]),
    total: [labels.grandTotal, total],
    fileName: pdfFileName(title),
    to,
    subject: joined([title, name], " · "),
    body: [...(customerName ? [wording.email.greeting(customerName), ""] : []), message, ...(name ? ["", name] : [])].join("\n"),
  };
}
