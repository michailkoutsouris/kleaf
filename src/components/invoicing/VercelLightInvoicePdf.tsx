import { invoiceDisplayNumber } from "@/lib/invoices-storage";
import {
  Document,
  Font,
  Image,
  Page,
  StyleSheet,
  Text,
  View,
  pdf,
} from "@react-pdf/renderer";
import { toDataURL } from "qrcode";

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
import { buildDocumentQrs, type PaymentSettings } from "@/lib/payment-qr";
import { noticeText } from "@/shared/business-documents";
import { printedTaxes } from "@/shared/tax-engine";

Font.register({
  family: "Noto Sans",
  fonts: [
    { src: "/fonts/NotoSans-Regular.ttf", fontWeight: 400 },
    { src: "/fonts/NotoSans-Bold.ttf", fontWeight: 700 },
  ],
});

const colors = {
  page: "#ffffff",
  border: "#e5e7eb",
  faintBorder: "#f3f4f6",
  text: "#111827",
  strong: "#111827",
  muted: "#6b7280",
  dim: "#6b7280",
  soft: "#4b5563",
};

const styles = StyleSheet.create({
  page: {
    backgroundColor: colors.page,
    color: colors.text,
    display: "flex",
    flexDirection: "column",
    fontFamily: "Noto Sans",
    fontSize: 9,
    padding: 0,
  },
  cancelledOverlay: {
    alignItems: "center",
    bottom: 0,
    justifyContent: "center",
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  cancelledStamp: {
    border: "3 solid #dc2626",
    color: "#dc2626",
    fontSize: 44,
    fontWeight: 700,
    letterSpacing: 6,
    opacity: 0.45,
    paddingHorizontal: 28,
    paddingVertical: 10,
    transform: "rotate(-24deg)",
  },
  notice: {
    borderBottom: `1 solid ${colors.border}`,
    color: colors.strong,
    fontSize: 9,
    fontWeight: 700,
    paddingHorizontal: 13,
    paddingVertical: 6,
    textAlign: "center",
  },
  header: {
    borderBottom: `1 solid ${colors.border}`,
    paddingHorizontal: 13,
    paddingVertical: 25,
  },
  invoiceTitle: {
    color: colors.strong,
    fontSize: 39,
    fontWeight: 400,
    lineHeight: 1,
  },
  topGrid: {
    borderBottom: `1 solid ${colors.border}`,
    flexDirection: "row",
    minHeight: 96,
  },
  serialBlock: {
    borderRight: `1 solid ${colors.border}`,
    paddingHorizontal: 13,
    paddingVertical: 17,
    width: 185,
  },
  factRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 9,
  },
  factLabel: {
    color: colors.dim,
    fontSize: 8.5,
  },
  factValue: {
    color: "#374151",
    fontSize: 8.5,
    width: 70,
  },
  topBlank: {
    borderRight: `1 solid ${colors.border}`,
    flex: 1,
  },
  sourceBadge: {
    alignItems: "flex-end",
    justifyContent: "flex-end",
    paddingBottom: 10,
    paddingHorizontal: 10,
    width: 98,
  },
  sourceBadgeText: {
    color: colors.strong,
    fontSize: 15,
    fontWeight: 700,
    textAlign: "right",
  },
  partyGrid: {
    borderBottom: `1 solid ${colors.border}`,
    flexDirection: "row",
    minHeight: 104,
  },
  partyBlock: {
    flex: 1,
    paddingHorizontal: 13,
    paddingVertical: 16,
  },
  partyBlockDivider: {
    borderRight: `1 solid ${colors.border}`,
  },
  partyTitle: {
    color: colors.dim,
    fontSize: 11,
    marginBottom: 10,
  },
  partyName: {
    color: colors.strong,
    fontSize: 11,
    fontWeight: 700,
    marginBottom: 5,
  },
  partyLine: {
    color: colors.soft,
    fontSize: 8.5,
    lineHeight: 1.35,
    marginBottom: 3,
  },
  partyDetail: {
    color: "#6b7280",
    fontSize: 8,
    lineHeight: 1.25,
    marginBottom: 2,
  },
  partyDetailValue: {
    color: colors.soft,
  },
  itemsSection: {
    borderBottom: `1 solid ${colors.border}`,
    flexGrow: 1,
    minHeight: 430,
  },
  tableHeader: {
    borderBottom: `1 solid ${colors.border}`,
    flexDirection: "row",
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  tableHeaderText: {
    color: colors.text,
    fontSize: 11,
  },
  itemCell: {
    flex: 1,
  },
  qtyCell: {
    textAlign: "right",
    width: 50,
  },
  priceCell: {
    textAlign: "right",
    width: 76,
  },
  totalCell: {
    textAlign: "right",
    width: 76,
  },
  lineRow: {
    borderBottom: `1 solid ${colors.faintBorder}`,
    flexDirection: "row",
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  lineDescription: {
    color: colors.text,
    fontSize: 9,
    fontWeight: 700,
  },
  lineNote: {
    color: colors.muted,
    fontSize: 7.5,
    lineHeight: 1.35,
    marginTop: 3,
  },
  numeric: {
    color: "#374151",
    fontSize: 8.5,
  },
  footer: {
    flexDirection: "row",
    minHeight: 151,
  },
  footerLeft: {
    borderRight: `1 solid ${colors.border}`,
    flex: 1,
    paddingHorizontal: 13,
    paddingVertical: 14,
  },
  footerRight: {
    flex: 1,
  },
  detailsText: {
    color: "#6b7280",
    fontSize: 8,
    lineHeight: 1.45,
    marginBottom: 4,
  },
  detailValue: {
    color: "#374151",
  },
  qrRow: {
    flexDirection: "row",
    gap: 14,
    marginBottom: 6,
    marginTop: 8,
  },
  qrItem: {
    alignItems: "center",
  },
  qrImage: {
    height: 64,
    width: 64,
  },
  qrCaption: {
    color: "#6b7280",
    fontSize: 6.5,
    marginTop: 2,
  },
  totalsBlock: {
    borderBottom: `1 solid ${colors.border}`,
    paddingHorizontal: 13,
    paddingVertical: 14,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  totalLabel: {
    color: colors.muted,
    fontSize: 9,
  },
  totalValue: {
    color: "#374151",
    fontSize: 9,
  },
  grandTotalBlock: {
    alignItems: "center",
    borderBottom: `1 solid ${colors.border}`,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 13,
    paddingVertical: 18,
  },
  grandTotalLabel: {
    color: colors.muted,
    fontSize: 11,
  },
  grandTotalValue: {
    color: colors.strong,
    fontSize: 17,
    fontWeight: 700,
  },
  wordsBlock: {
    paddingHorizontal: 13,
    paddingVertical: 14,
  },
  wordsLabel: {
    color: colors.muted,
    fontSize: 8,
    marginBottom: 10,
  },
  wordsValue: {
    color: "#374151",
    fontSize: 9,
  },
});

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
  divider,
}: {
  title: string;
  party: InvoicePartySnapshot;
  labels: InvoiceRecord["labels"];
  includeContact?: boolean;
  divider?: boolean;
}) {
  const address = partyAddress(party);
  const details = partyDetails(labels, party, includeContact);

  return (
    <View style={[styles.partyBlock, divider ? styles.partyBlockDivider : null]}>
      <Text style={styles.partyTitle}>{title}</Text>
      <Text style={styles.partyName}>{party.name || "—"}</Text>
      {address ? <Text style={styles.partyLine}>{address}</Text> : null}
      {details.map((detail) => (
        <Text key={`${title}-${detail.label}`} style={styles.partyDetail}>
          {detail.label.toUpperCase()}{" "}
          <Text style={styles.partyDetailValue}>{detail.value}</Text>
        </Text>
      ))}
    </View>
  );
}

export interface DocumentQrImages {
  /** EPC/IRIS payment QR as a PNG data URL + its RF creditor reference. */
  paymentDataUrl?: string;
  paymentRf?: string;
}

interface VercelLightInvoicePdfProps {
  invoice: InvoiceRecord;
  /** Optional payment QR, pre-rendered as a data URL. The app prints no tax-authority QR, mark or type code. */
  qrs?: DocumentQrImages;
}

const DELIVERY_PURPOSE_PDF: Record<string, { en: string; el: string }> = {
  sale: { en: "Sale", el: "Πώληση" },
  return: { en: "Return", el: "Επιστροφή" },
  storage: { en: "Storage", el: "Φύλαξη" },
  internal_transfer: { en: "Internal transfer", el: "Ενδοδιακίνηση" },
};

/** Transport facts printed on δελτία αποστολής instead of payment/totals. */
function deliveryPdfRows(invoice: InvoiceRecord) {
  const details = invoice.deliveryDetails ?? {};
  const el = invoice.language !== "en";
  const rows: Array<{ label: string; value: string }> = [];
  if (details.vehiclePlate)
    rows.push({ label: el ? "Αρ. οχήματος" : "Vehicle plate", value: details.vehiclePlate });
  const purpose = DELIVERY_PURPOSE_PDF[details.purpose ?? "sale"];
  rows.push({ label: el ? "Σκοπός διακίνησης" : "Movement purpose", value: el ? purpose.el : purpose.en });
  if (details.dispatchDate)
    rows.push({ label: el ? "Ημ/νία αποστολής" : "Dispatch date", value: formatInvoiceDate(details.dispatchDate, invoice.language) });
  if (details.loadingAddress)
    rows.push({ label: el ? "Τόπος φόρτωσης" : "Loading address", value: details.loadingAddress });
  if (details.unloadingAddress)
    rows.push({ label: el ? "Τόπος παράδοσης" : "Unloading address", value: details.unloadingAddress });
  return rows;
}

const VercelLightInvoicePdf = ({ invoice, qrs }: VercelLightInvoicePdfProps) => {
  const labels = invoice.labels;
  const currency = invoice.totals.currency || invoice.currency;
  const title = `${labels.title} ${invoiceDisplayNumber(invoice)}`;
  const template = templateLabels(invoice);
  const secondaryIdentifier =
    invoice.sourceSalePublicId || invoice.sourcePublicId || invoice.issuerSnapshot.taxId;
  const hasDiscount = Math.abs(Number(invoice.totals.discountAmount ?? 0)) > 0;
  const isDeliveryNote = invoice.documentKind === "delivery_note";
  const notice = noticeText(invoice.notice, invoice.language);

  return (
    <Document
      title={title}
      author={invoice.issuerSnapshot.name || "LM Korvin"}
    >
      <Page size="A4" style={styles.page}>
        {/* The validity notice it was issued with, on top of every page. */}
        {notice ? (
          <Text style={styles.notice} fixed>
            {notice}
          </Text>
        ) : null}
        <View style={styles.header}>
          <Text style={styles.invoiceTitle}>{title}</Text>
        </View>

        <View style={styles.topGrid}>
          <View style={styles.serialBlock}>
            <View style={styles.factRow}>
              <Text style={styles.factLabel}>{template.serialNumber}</Text>
              <Text style={styles.factValue}>{getInvoiceSerialNumber(invoice)}</Text>
            </View>
            <View style={styles.factRow}>
              <Text style={styles.factLabel}>{labels.issueDate}</Text>
              <Text style={styles.factValue}>
                {formatInvoiceDate(invoice.issueDate, invoice.language)}
              </Text>
            </View>
            <View style={styles.factRow}>
              <Text style={styles.factLabel}>{labels.currency}</Text>
              <Text style={styles.factValue}>{currency}</Text>
            </View>
          </View>
          <View style={styles.topBlank} />
          <View style={styles.sourceBadge}>
            {secondaryIdentifier ? (
              <Text style={styles.sourceBadgeText}>{secondaryIdentifier}</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.partyGrid}>
          <PartyBlock
            title={template.billedBy}
            party={invoice.issuerSnapshot}
            labels={labels}
            divider
          />
          <PartyBlock
            title={template.billedTo}
            party={invoice.customerSnapshot}
            labels={labels}
            includeContact
          />
        </View>

        <View style={styles.itemsSection}>
          <View style={styles.tableHeader}>
            <Text style={[styles.tableHeaderText, styles.itemCell]}>
              {template.item}
            </Text>
            <Text style={[styles.tableHeaderText, styles.qtyCell]}>
              {template.qty}
            </Text>
            {!isDeliveryNote ? (
              <Text style={[styles.tableHeaderText, styles.priceCell]}>
                {template.price}
              </Text>
            ) : null}
            {!isDeliveryNote ? (
              <Text style={[styles.tableHeaderText, styles.totalCell]}>
                {template.total}
              </Text>
            ) : null}
          </View>
          {invoice.lineItems.map((item) => {
            const taxes = printedTaxes(item.taxes, invoice.language);
            return (
            <View key={item.id} style={styles.lineRow}>
              <View style={styles.itemCell}>
                <Text style={styles.lineDescription}>{item.description}</Text>
                {item.notes ? <Text style={styles.lineNote}>{item.notes}</Text> : null}
                {!isDeliveryNote ? (
                  <Text style={styles.lineNote}>
                    {/* A document from before the tax engine keeps its single rate. */}
                    {taxes.label || `${labels.vatRate} ${formatInvoicePercent(item.vatRate, invoice.language)}`}
                  </Text>
                ) : null}
                {!isDeliveryNote
                  ? taxes.notes.map((note) => (
                      <Text key={note} style={styles.lineNote}>
                        {note}
                      </Text>
                    ))
                  : null}
              </View>
              <Text style={[styles.numeric, styles.qtyCell]}>
                {item.quantity} {item.unit}
              </Text>
              {!isDeliveryNote ? (
                <Text style={[styles.numeric, styles.priceCell]}>
                  {formatInvoiceMoney(item.unitPrice, currency, invoice.language)}
                </Text>
              ) : null}
              {!isDeliveryNote ? (
                <Text style={[styles.numeric, styles.totalCell]}>
                  {formatInvoiceMoney(item.grossAmount, currency, invoice.language)}
                </Text>
              ) : null}
            </View>
            );
          })}
        </View>

        <View style={styles.footer}>
          <View style={styles.footerLeft}>
            {invoice.sourceMetadata?.map((item) => (
              <Text key={`${item.label}-${item.value}`} style={styles.detailsText}>
                {item.label} <Text style={styles.detailValue}>{item.value}</Text>
              </Text>
            ))}
            {!isDeliveryNote ? (
              <Text style={styles.detailsText}>
                {labels.paymentMethod}{" "}
                <Text style={styles.detailValue}>{getInvoicePaymentLabel(invoice)}</Text>
              </Text>
            ) : null}
            {isDeliveryNote
              ? deliveryPdfRows(invoice).map((row) => (
                  <Text key={row.label} style={styles.detailsText}>
                    {row.label}{" "}
                    <Text style={styles.detailValue}>{row.value}</Text>
                  </Text>
                ))
              : null}
            {invoice.notes ? (
              <Text style={styles.detailsText}>{invoice.notes}</Text>
            ) : null}
            {qrs?.paymentDataUrl ? (
              <View style={styles.qrRow}>
                <View style={styles.qrItem}>
                  <Image src={qrs.paymentDataUrl} style={styles.qrImage} />
                  <Text style={styles.qrCaption}>
                    {invoice.language === "en" ? "Pay (IRIS/SEPA)" : "Πληρωμή (IRIS/SEPA)"}
                  </Text>
                  {qrs.paymentRf ? (
                    <Text style={styles.qrCaption}>{qrs.paymentRf}</Text>
                  ) : null}
                </View>
              </View>
            ) : null}
          </View>

          <View style={styles.footerRight}>
            {isDeliveryNote ? null : (
            <>
            <View style={styles.totalsBlock}>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>{labels.subtotal}</Text>
                <Text style={styles.totalValue}>
                  {formatInvoiceMoney(
                    invoice.totals.netAmount,
                    currency,
                    invoice.language,
                  )}
                </Text>
              </View>
              {hasDiscount ? (
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>{labels.discount}</Text>
                  <Text style={styles.totalValue}>
                    {formatInvoiceMoney(
                      invoice.totals.discountAmount,
                      currency,
                      invoice.language,
                    )}
                  </Text>
                </View>
              ) : null}
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>{labels.totalVat}</Text>
                <Text style={styles.totalValue}>
                  {formatInvoiceMoney(
                    invoice.totals.vatAmount,
                    currency,
                    invoice.language,
                  )}
                </Text>
              </View>
            </View>

            <View style={styles.grandTotalBlock}>
              <Text style={styles.grandTotalLabel}>{labels.grandTotal}</Text>
              <Text style={styles.grandTotalValue}>
                {formatInvoiceMoney(
                  invoice.totals.payableAmount,
                  currency,
                  invoice.language,
                )}
              </Text>
            </View>

            <View style={styles.wordsBlock}>
              <Text style={styles.wordsLabel}>
                {getInvoiceTotalInWordsLabel(invoice.language)}
              </Text>
              <Text style={styles.wordsValue}>
                {formatInvoiceTotalInWords(invoice)}
              </Text>
            </View>
            </>
            )}
          </View>
        </View>

        {invoice.cancelledAt ? (
          <View style={styles.cancelledOverlay} fixed>
            <Text style={styles.cancelledStamp}>
              {invoice.language === "en" ? "CANCELLED" : "ΑΚΥΡΩΜΕΝΟ"}
            </Text>
          </View>
        ) : null}
      </Page>
    </Document>
  );
};

/** The invoice as a PDF, for saving through the save dialog or attaching to an email draft. */
export async function renderInvoicePdf(
  invoice: InvoiceRecord,
  qrs?: DocumentQrImages,
): Promise<Blob> {
  return pdf(<VercelLightInvoicePdf invoice={invoice} qrs={qrs} />).toBlob();
}

/** The PDF the Invoicing page saves, emails and prints from: the document with its payment QR when one applies. */
export async function renderDocumentPdf(invoice: InvoiceRecord, payment: PaymentSettings | null | undefined): Promise<Blob> {
  const qrs = buildDocumentQrs(invoice, payment);
  const paymentDataUrl = qrs.payment ? await toDataURL(qrs.payment.payload, { margin: 1 }) : undefined;
  return renderInvoicePdf(invoice, { paymentDataUrl, paymentRf: qrs.payment?.rf });
}
