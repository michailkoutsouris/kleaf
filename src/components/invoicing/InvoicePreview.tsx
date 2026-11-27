import { invoiceDisplayNumber } from "@/lib/invoices-storage";
import type { InvoicePartySnapshot, InvoiceRecord } from "@/lib/invoices-storage";
import {
  formatInvoiceDate,
  formatInvoiceMoney,
  formatInvoicePercent,
  formatInvoiceTotalInWords,
  getInvoicePaymentLabel,
  getInvoiceSerialNumber,
  getInvoiceTotalInWordsLabel,
} from "@/lib/invoice-format";
import { cn } from "@/lib/utils";
import { documentPayment, paymentLabels, type PaymentSettings } from "@/lib/payment-details";
import { noticeText } from "@/shared/business-documents";
import { printedTaxes } from "@/shared/tax-engine";

interface InvoicePreviewProps {
  invoice: InvoiceRecord;
  className?: string;
  scale?: "page" | "compact";
  /** The business's bank account: a payable document prints it with its RF reference. */
  paymentSettings?: PaymentSettings | null;
}

function partyAddress(party: InvoicePartySnapshot) {
  return [party.address, party.postalCode, party.city, party.country]
    .filter(Boolean)
    .join(", ");
}

function partyDetails(
  labels: InvoiceRecord["labels"],
  party: InvoicePartySnapshot,
  includeContact = false,
) {
  return [
    includeContact && party.contactName
      ? { label: labels.contactName, value: party.contactName }
      : null,
    party.taxId ? { label: labels.taxId, value: party.taxId } : null,
    party.taxOffice ? { label: labels.taxOffice, value: party.taxOffice } : null,
    party.gemiNumber ? { label: labels.gemi, value: party.gemiNumber } : null,
    party.profession ? { label: labels.profession, value: party.profession } : null,
  ].filter(Boolean) as Array<{ label: string; value: string }>;
}

function templateLabels(invoice: InvoiceRecord) {
  if (invoice.language === "en") {
    return {
      serialNumber: "Serial Number",
      billedBy: "Billed By",
      billedTo: "Billed To",
      item: "Item",
      qty: "Qty",
      price: "Price",
      total: "Total",
    };
  }

  return {
    serialNumber: "Σειριακός αριθμός",
    billedBy: invoice.labels.issuer,
    billedTo: invoice.labels.customer,
    item: invoice.labels.description,
    qty: invoice.labels.quantity,
    price: invoice.labels.unitPrice,
    total: invoice.labels.gross,
  };
}

function PartyBlock({
  title,
  party,
  labels,
  includeContact,
}: {
  title: string;
  party: InvoicePartySnapshot;
  labels: InvoiceRecord["labels"];
  includeContact?: boolean;
}) {
  const address = partyAddress(party);
  const details = partyDetails(labels, party, includeContact);

  return (
    <section className="min-h-[132px] px-6 py-5">
      <h2 className="text-[15px] font-medium text-[#6b7280]">{title}</h2>
      <div className="mt-3 space-y-1.5">
        <p className="text-[15px] font-medium text-[#111827]">
          {party.name || "—"}
        </p>
        {address ? (
          <p className="text-[12px] leading-5 text-[#4b5563]">{address}</p>
        ) : null}
        {details.map((detail) => (
          <p
            key={`${title}-${detail.label}`}
            className="text-[11px] leading-4 text-[#6b7280]"
          >
            <span className="uppercase">{detail.label}</span>{" "}
            <span className="text-[#374151]">{detail.value}</span>
          </p>
        ))}
      </div>
    </section>
  );
}

const InvoicePreview = ({
  invoice,
  className,
  scale = "page",
  paymentSettings,
}: InvoicePreviewProps) => {
  const labels = invoice.labels;
  const currency = invoice.totals.currency || invoice.currency;
  const compact = scale === "compact";
  const title = `${labels.title} ${invoiceDisplayNumber(invoice)}`;
  const template = templateLabels(invoice);
  const secondaryIdentifier =
    invoice.sourceSalePublicId || invoice.sourcePublicId || invoice.issuerSnapshot.taxId;
  const hasDiscount = Math.abs(Number(invoice.totals.discountAmount ?? 0)) > 0;
  const isDeliveryNote = invoice.documentKind === "delivery_note";
  const deliveryDetails = invoice.deliveryDetails ?? {};
  const deliveryRows: Array<{ label: string; value: string }> = isDeliveryNote
    ? [
        deliveryDetails.vehiclePlate
          ? { label: invoice.language === "en" ? "Vehicle plate" : "Αρ. οχήματος", value: deliveryDetails.vehiclePlate }
          : null,
        deliveryDetails.dispatchDate
          ? { label: invoice.language === "en" ? "Dispatch date" : "Ημ/νία αποστολής", value: deliveryDetails.dispatchDate }
          : null,
        deliveryDetails.loadingAddress
          ? { label: invoice.language === "en" ? "Loading address" : "Τόπος φόρτωσης", value: deliveryDetails.loadingAddress }
          : null,
        deliveryDetails.unloadingAddress
          ? { label: invoice.language === "en" ? "Unloading address" : "Τόπος παράδοσης", value: deliveryDetails.unloadingAddress }
          : null,
      ].filter((row): row is { label: string; value: string } => row !== null)
    : [];
  const isCancelled = Boolean(invoice.cancelledAt);
  const cancelledLabel = invoice.language === "en" ? "CANCELLED" : "ΑΚΥΡΩΜΕΝΟ";
  const payment = documentPayment(invoice, paymentSettings);
  const paymentText = paymentLabels(invoice.language);
  const notice = noticeText(invoice.notice, invoice.language);

  return (
    <article
      className={cn(
        "relative mx-auto flex w-full flex-col overflow-hidden bg-white text-[#111827] shadow-sm ring-1 ring-[#e5e7eb]",
        compact
          ? "max-w-[794px] rounded-md text-[12px]"
          : "max-w-[794px] rounded-sm text-[12px]",
        className,
      )}
    >
      {isCancelled ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
        >
          <span className="-rotate-[24deg] select-none border-4 border-[#dc2626]/50 px-8 py-3 text-[56px] font-bold uppercase tracking-[0.2em] text-[#dc2626]/50">
            {cancelledLabel}
          </span>
        </div>
      ) : null}
      {notice ? (
        <p className="border-b border-[#e5e7eb] px-6 py-2 text-center text-[12px] font-bold text-[#111827]">
          {notice}
        </p>
      ) : null}
      <header className="border-b border-[#e5e7eb] px-6 py-7">
        <h1
          className={cn(
            "font-sans font-normal leading-none tracking-normal text-[#111827]",
            compact ? "text-[44px]" : "text-[56px]",
          )}
        >
          {title}
        </h1>
      </header>

      <section className="grid min-h-[136px] grid-cols-1 border-b border-[#e5e7eb] sm:grid-cols-[246px_minmax(0,1fr)_130px]">
        <dl className="space-y-3 border-[#e5e7eb] px-6 py-6 sm:border-r">
          <div className="grid grid-cols-[1fr_1fr] gap-4">
            <dt className="text-[12px] text-[#6b7280]">
              {template.serialNumber}
            </dt>
            <dd className="text-[12px] text-[#374151]">
              {getInvoiceSerialNumber(invoice)}
            </dd>
          </div>
          <div className="grid grid-cols-[1fr_1fr] gap-4">
            <dt className="text-[12px] text-[#6b7280]">{labels.issueDate}</dt>
            <dd className="text-[12px] text-[#374151]">
              {formatInvoiceDate(invoice.issueDate, invoice.language)}
            </dd>
          </div>
          <div className="grid grid-cols-[1fr_1fr] gap-4">
            <dt className="text-[12px] text-[#6b7280]">{labels.currency}</dt>
            <dd className="text-[12px] text-[#374151]">{currency}</dd>
          </div>
        </dl>
        <div className="hidden border-r border-[#e5e7eb] sm:block" />
        <div className="flex items-end justify-end px-5 py-4">
          {secondaryIdentifier ? (
            <p className="break-all text-right text-[20px] font-bold leading-tight text-[#111827]">
              {secondaryIdentifier}
            </p>
          ) : null}
        </div>
      </section>

      <section className="grid border-b border-[#e5e7eb] md:grid-cols-2">
        <div className="border-[#e5e7eb] md:border-r">
          <PartyBlock
            title={template.billedBy}
            party={invoice.issuerSnapshot}
            labels={labels}
          />
        </div>
        <PartyBlock
          title={template.billedTo}
          party={invoice.customerSnapshot}
          labels={labels}
          includeContact
        />
      </section>

      <section className="flex min-h-[540px] flex-1 flex-col border-b border-[#e5e7eb]">
        <div className="grid grid-cols-[minmax(0,1fr)_72px_104px_104px] border-b border-[#e5e7eb] px-6 py-4 text-[15px] text-[#111827]">
          <div>{template.item}</div>
          <div className="text-right">{template.qty}</div>
          <div className="text-right">{isDeliveryNote ? "" : template.price}</div>
          <div className="text-right">{isDeliveryNote ? "" : template.total}</div>
        </div>
        <div className="flex-1">
          {invoice.lineItems.map((item) => {
            const taxes = printedTaxes(item.taxes, invoice.language);
            return (
            <div
              key={item.id}
              className="grid grid-cols-[minmax(0,1fr)_72px_104px_104px] border-b border-[#f3f4f6] px-6 py-4 text-[12px]"
            >
              <div className="min-w-0">
                <p className="font-medium text-[#111827]">{item.description}</p>
                {item.notes ? (
                  <p className="mt-1 text-[11px] leading-4 text-[#6b7280]">
                    {item.notes}
                  </p>
                ) : null}
                {!isDeliveryNote ? (
                  <p className="mt-1 text-[11px] leading-4 text-[#6b7280]">
                    {/* A document from before the tax engine keeps its single rate. */}
                    {taxes.label || `${labels.vatRate} ${formatInvoicePercent(item.vatRate, invoice.language)}`}
                  </p>
                ) : null}
                {!isDeliveryNote
                  ? taxes.notes.map((note) => (
                      <p key={note} className="mt-1 text-[11px] leading-4 text-[#6b7280]">
                        {note}
                      </p>
                    ))
                  : null}
              </div>
              <div className="text-right tabular-nums text-[#374151]">
                {item.quantity} {item.unit}
              </div>
              <div className="text-right tabular-nums text-[#374151]">
                {isDeliveryNote ? "" : formatInvoiceMoney(item.unitPrice, currency, invoice.language)}
              </div>
              <div className="text-right tabular-nums text-[#111827]">
                {isDeliveryNote ? "" : formatInvoiceMoney(item.grossAmount, currency, invoice.language)}
              </div>
            </div>
            );
          })}
        </div>
      </section>

      <footer className="grid min-h-[214px] md:grid-cols-2">
        <section className="border-[#e5e7eb] px-6 py-5 md:border-r">
          <div className="space-y-4 text-[11px] leading-5 text-[#6b7280]">
            {invoice.sourceMetadata?.length ? (
              <dl>
                {invoice.sourceMetadata.map((item) => (
                  <div
                    key={`${item.label}-${item.value}`}
                    className="grid grid-cols-[120px_minmax(0,1fr)] gap-3"
                  >
                    <dt>{item.label}</dt>
                    <dd className="text-[#374151]">{item.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {!isDeliveryNote ? (
              <p>
                <span>{labels.paymentMethod}</span>{" "}
                <span className="text-[#374151]">{getInvoicePaymentLabel(invoice)}</span>
              </p>
            ) : null}
            {deliveryRows.length ? (
              <dl>
                {deliveryRows.map((row) => (
                  <div
                    key={row.label}
                    className="grid grid-cols-[120px_minmax(0,1fr)] gap-3"
                  >
                    <dt>{row.label}</dt>
                    <dd className="text-[#374151]">{row.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {payment ? (
              <dl className="space-y-1">
                {[
                  { label: "IBAN", value: payment.iban },
                  { label: paymentText.beneficiary, value: payment.beneficiary },
                  ...(payment.bic ? [{ label: "BIC", value: payment.bic }] : []),
                  { label: paymentText.reference, value: payment.rf },
                ].map((row) => (
                  <div key={row.label} className="grid grid-cols-[120px_minmax(0,1fr)] gap-3">
                    <dt>{row.label}</dt>
                    <dd className="tabular-nums text-[#374151]">{row.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {invoice.notes ? (
              <p className="whitespace-pre-wrap text-[#4b5563]">{invoice.notes}</p>
            ) : null}
          </div>
        </section>

        <section>
          {isDeliveryNote ? null : (
          <>
          <dl className="border-b border-[#e5e7eb] px-6 py-5 text-[12px]">
            <div className="flex justify-between gap-6 py-1">
              <dt className="text-[#6b7280]">{labels.subtotal}</dt>
              <dd className="tabular-nums text-[#374151]">
                {formatInvoiceMoney(
                  invoice.totals.netAmount,
                  currency,
                  invoice.language,
                )}
              </dd>
            </div>
            {hasDiscount ? (
              <div className="flex justify-between gap-6 py-1">
                <dt className="text-[#6b7280]">{labels.discount}</dt>
                <dd className="tabular-nums text-[#374151]">
                  {formatInvoiceMoney(
                    invoice.totals.discountAmount,
                    currency,
                    invoice.language,
                  )}
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-6 py-1">
              <dt className="text-[#6b7280]">{labels.totalVat}</dt>
              <dd className="tabular-nums text-[#374151]">
                {formatInvoiceMoney(
                  invoice.totals.vatAmount,
                  currency,
                  invoice.language,
                )}
              </dd>
            </div>
          </dl>
          <dl className="flex items-center justify-between gap-6 border-b border-[#e5e7eb] px-6 py-6">
            <dt className="text-[15px] text-[#6b7280]">{labels.grandTotal}</dt>
            <dd className="text-right text-[22px] font-bold tabular-nums text-[#111827]">
              {formatInvoiceMoney(
                invoice.totals.payableAmount,
                currency,
                invoice.language,
              )}
            </dd>
          </dl>
          <div className="px-6 py-5">
            <p className="text-[11px] text-[#6b7280]">
              {getInvoiceTotalInWordsLabel(invoice.language)}
            </p>
            <p className="mt-3 text-[12px] text-[#374151]">
              {formatInvoiceTotalInWords(invoice)}
            </p>
          </div>
          </>
          )}
        </section>
      </footer>
    </article>
  );
};

export default InvoicePreview;
