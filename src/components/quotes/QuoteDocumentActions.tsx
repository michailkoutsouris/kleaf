// The quote for the customer: Save PDF, Email draft and Print (DocumentActions),
// all from one QuoteDocument, so the PDF and the printed sheet match.
import { DocumentActions } from "@/components/documents/DocumentActions";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/lib/i18n";
import { quoteDocument, type IssuerProfile, type QuoteDocument } from "@/lib/quote-document";
import type { QuoteRecord } from "@/lib/quotes-storage";
import type { DocumentTitles } from "@/shared/business-documents";

const renderPdf = async (quote: QuoteDocument) => (await import("@/components/quotes/QuotePdf")).renderQuotePdf(quote);

function Party({ title, party }: { title: string; party: QuoteDocument["business"] }) {
  return (
    <div>
      <p className="text-[#525252]">{title}</p>
      <p className="font-semibold">{party?.name ?? "—"}</p>
      {party?.details.map((line) => <p key={line}>{line}</p>)}
    </div>
  );
}

export function QuoteDocumentActions({
  quote,
  profile,
  titles,
}: {
  quote: QuoteRecord;
  profile?: IssuerProfile | null;
  titles?: DocumentTitles | null;
}) {
  const document = quoteDocument(quote, profile, titles);
  const { labels } = document;
  return (
    <DocumentActions
      label={t("For the customer")}
      hideLabel
      draft={document}
      renderPdf={() => renderPdf(document)}
      savedMessage={t("The quote was saved and a draft opened in your mail app.")}
    >
      {document.notice ? <p className="text-center font-bold">{document.notice}</p> : null}
      <h1 className="text-2xl font-semibold">{document.title}</h1>
      <dl className="flex gap-8">
        {document.facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[#525252]">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid grid-cols-2 gap-8">
        <Party title={labels.from} party={document.business} />
        <Party title={labels.to} party={document.customer} />
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{labels.item}</TableHead>
            <TableHead className="text-right">{labels.quantity}</TableHead>
            <TableHead className="text-right">{labels.unitPrice}</TableHead>
            <TableHead className="text-right">{labels.total}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {document.lines.map((line, index) => (
            <TableRow key={index}>
              <TableCell>
                <p className="font-semibold">{line.name}</p>
                <p className="text-[#525252]">{line.note}</p>
              </TableCell>
              <TableCell className="text-right">{line.quantity}</TableCell>
              <TableCell className="text-right">{line.unitPrice}</TableCell>
              <TableCell className="text-right">{line.total}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <dl className="ml-auto grid w-72 grid-cols-2 gap-y-1">
        {[...document.totals, document.total].map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-[#525252]">{label}</dt>
            <dd className="text-right font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {document.notes ? <p className="whitespace-pre-wrap">{document.notes}</p> : null}
    </DocumentActions>
  );
}
