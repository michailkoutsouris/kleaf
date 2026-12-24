// A quote as the document the owner hands the customer (see
// printed-document.ts): the business profile, customer, lines, totals and
// validity, in the quote's language and currency.
import { fileName } from "@/shared/file-name";
import { joined, presentRows, type SheetDocument } from "@/lib/printed-document";
import type { QuoteRecord } from "./quotes-storage";
import { buildIssuerSnapshot, documentTitle, noticeText, type DocumentTitles, type IssuerProfile } from "@/shared/business-documents";
import { documentWording } from "@/shared/document-wording";
import { printedTaxes } from "@/shared/tax-engine";
import { formatDocumentDate, formatDocumentMoney, formatDocumentNumber } from "@/shared/document-format";
import { formatAddress } from "@/shared/address";

/** Its number in the quote series, or its id while it has none. */
export const quoteDisplayNumber = (quote: Partial<Pick<QuoteRecord, "documentNumber">> & Pick<QuoteRecord, "id">) => quote.documentNumber ?? quote.id;

type QuoteLine = NonNullable<QuoteRecord["items"]>[number];
/** A quote, or a repair estimate, which brings what is printed and no more (features/vehicles/repair-order-documents.ts). */
type PrintedQuote = Omit<Partial<QuoteRecord>, "items"> &
  Pick<QuoteRecord, "id" | "language" | "currency" | "notice" | "subtotal" | "discountAmount" | "vatAmount" | "total"> & {
    items?: Array<Partial<QuoteLine> & Pick<QuoteLine, "name" | "quantity" | "unitPrice" | "discountAmount" | "lineTotal" | "taxes">>;
  };

/**
 * `profile` is the live business profile (businessProfile.getBusinessProfile):
 * a draft prints it, and so does a quote that left draft before the profile
 * was complete; otherwise the quote prints the issuer it froze then.
 * `titles` are the business file's document titles (settings `documentTitles`,
 * from its country preset): the quote's title is the one in the quote's language.
 * `locale` is the business's format (Business.documentLocale): dates and figures print in it.
 * `estimate` words a repair estimate, which has its own name and email text.
 */
export function quoteDocument(
  quote: PrintedQuote,
  profile: IssuerProfile | null | undefined,
  titles: DocumentTitles | null | undefined,
  locale: string,
  estimate?: { title: string; body: (code: string, total: string) => string },
): SheetDocument {
  const number = quoteDisplayNumber(quote);
  // The quote is written in its own language, whatever the interface's.
  const language = quote.language;
  const money = (value: number) => formatDocumentMoney(value, quote.currency, locale);
  const wording = documentWording(language);
  const { labels, template } = wording;
  const title = joined([estimate?.title ?? documentTitle(titles, "quote", language), number]);
  const issuer = quote.issuerSnapshot ?? buildIssuerSnapshot(profile ?? {}, undefined);
  const name = issuer.name.trim();
  const customerName = quote.customerName?.trim() ?? "";
  const to = quote.customerEmail?.trim() ?? "";
  const validUntil = quote.validUntil ? formatDocumentDate(quote.validUntil, locale) : null;
  const total = money(quote.total);
  const message = estimate?.body(number, total) ?? wording.email.quote(number, total, validUntil);

  return {
    layout: "sheet",
    title,
    author: name,
    notice: noticeText(quote.notice, language),
    facts: presentRows([
      [labels.issueDate, quote.issueDate && formatDocumentDate(quote.issueDate, locale)],
      [template.validUntil, validUntil],
    ]),
    parties: [
      {
        title: labels.issuer,
        name: name || "—",
        lines: [formatAddress({ address: issuer.address, postalCode: issuer.postalCode, city: issuer.city, region: issuer.region })].filter(Boolean),
        details: name
          ? presentRows([
              [labels.profession, issuer.profession?.trim()],
              [labels.taxId, issuer.taxId?.trim()],
              [labels.taxOffice, issuer.taxOffice?.trim()],
            ])
          : [],
      },
      { title: labels.customer, name: customerName || wording.source.walkInCustomer, lines: customerName && to ? [to] : [], details: [] },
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
        quantity: formatDocumentNumber(item.quantity, locale),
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
    // Nothing is due on an estimate.
    total: [estimate ? template.total : labels.grandTotal, total],
    fileName: fileName(title, "pdf"),
    to,
    subject: joined([title, name], " · "),
    body: [...(customerName ? [wording.email.greeting(customerName), ""] : []), message, ...(name ? ["", name] : [])].join("\n"),
  };
}
