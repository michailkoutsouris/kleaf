// The quote/pro-forma as a PDF, in the invoice template's style
// (VercelLightInvoicePdf) and built in the window with @react-pdf/renderer.
// Noto Sans is embedded, so Latin, Greek and Cyrillic names render.
import { Document, Font, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";

import type { QuoteDocument } from "@/lib/quote-document";

Font.register({
  family: "Noto Sans",
  fonts: [
    { src: "/fonts/NotoSans-Regular.ttf", fontWeight: 400 },
    { src: "/fonts/NotoSans-Bold.ttf", fontWeight: 700 },
  ],
});

const border = "1 solid #e5e7eb";
const styles = StyleSheet.create({
  page: { fontFamily: "Noto Sans", fontSize: 9, color: "#111827" },
  notice: { borderBottom: border, fontWeight: 700, paddingHorizontal: 13, paddingVertical: 6, textAlign: "center" },
  header: { borderBottom: border, paddingHorizontal: 13, paddingVertical: 25 },
  title: { fontSize: 32, lineHeight: 1 },
  facts: { borderBottom: border, flexDirection: "row", paddingHorizontal: 13, paddingVertical: 14, gap: 32 },
  factLabel: { color: "#6b7280", fontSize: 8.5, marginBottom: 3 },
  factValue: { color: "#374151", fontSize: 9 },
  parties: { borderBottom: border, flexDirection: "row", minHeight: 96 },
  party: { flex: 1, paddingHorizontal: 13, paddingVertical: 16 },
  partyDivider: { borderRight: border },
  partyTitle: { color: "#6b7280", fontSize: 11, marginBottom: 10 },
  partyName: { fontSize: 11, fontWeight: 700, marginBottom: 5 },
  partyLine: { color: "#4b5563", fontSize: 8.5, lineHeight: 1.35, marginBottom: 3 },
  items: { borderBottom: border, flexGrow: 1, minHeight: 360 },
  row: { flexDirection: "row", paddingHorizontal: 13, paddingVertical: 11, borderBottom: "1 solid #f3f4f6" },
  headRow: { borderBottom: border, paddingVertical: 12 },
  headText: { fontSize: 11 },
  item: { flex: 1 },
  qty: { textAlign: "right", width: 50 },
  amount: { textAlign: "right", width: 80 },
  lineName: { fontWeight: 700 },
  lineNote: { color: "#6b7280", fontSize: 7.5, marginTop: 3 },
  numeric: { color: "#374151", fontSize: 8.5 },
  footer: { flexDirection: "row", minHeight: 120 },
  notes: { borderRight: border, flex: 1, paddingHorizontal: 13, paddingVertical: 14, color: "#6b7280", fontSize: 8, lineHeight: 1.45 },
  totals: { flex: 1 },
  totalsBlock: { borderBottom: border, paddingHorizontal: 13, paddingVertical: 14 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  totalLabel: { color: "#6b7280" },
  totalValue: { color: "#374151" },
  grandTotal: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 13, paddingVertical: 18 },
  grandTotalLabel: { color: "#6b7280", fontSize: 11 },
  grandTotalValue: { fontSize: 17, fontWeight: 700 },
});

function Party({ title, party, divider }: { title: string; party: QuoteDocument["business"]; divider?: boolean }) {
  return (
    <View style={[styles.party, divider ? styles.partyDivider : {}]}>
      <Text style={styles.partyTitle}>{title}</Text>
      <Text style={styles.partyName}>{party?.name || "—"}</Text>
      {party?.details.map((line) => (
        <Text key={line} style={styles.partyLine}>
          {line}
        </Text>
      ))}
    </View>
  );
}

export function QuotePdfDocument({ quote }: { quote: QuoteDocument }) {
  const { labels } = quote;
  return (
    <Document title={quote.title} author={quote.business?.name || "LM Korvin"}>
      <Page size="A4" style={styles.page}>
        {/* The validity notice it was issued with, on top of every page. */}
        {quote.notice ? (
          <Text style={styles.notice} fixed>
            {quote.notice}
          </Text>
        ) : null}
        <View style={styles.header}>
          <Text style={styles.title}>{quote.title}</Text>
        </View>
        <View style={styles.facts}>
          {quote.facts.map(([label, value]) => (
            <View key={label}>
              <Text style={styles.factLabel}>{label}</Text>
              <Text style={styles.factValue}>{value}</Text>
            </View>
          ))}
        </View>
        <View style={styles.parties}>
          <Party title={labels.from} party={quote.business} divider />
          <Party title={labels.to} party={quote.customer} />
        </View>
        <View style={styles.items}>
          <View style={[styles.row, styles.headRow]}>
            <Text style={[styles.headText, styles.item]}>{labels.item}</Text>
            <Text style={[styles.headText, styles.qty]}>{labels.quantity}</Text>
            <Text style={[styles.headText, styles.amount]}>{labels.unitPrice}</Text>
            <Text style={[styles.headText, styles.amount]}>{labels.total}</Text>
          </View>
          {quote.lines.map((line, index) => (
            <View key={index} style={styles.row} wrap={false}>
              <View style={styles.item}>
                <Text style={styles.lineName}>{line.name}</Text>
                {line.note ? <Text style={styles.lineNote}>{line.note}</Text> : null}
              </View>
              <Text style={[styles.numeric, styles.qty]}>{line.quantity}</Text>
              <Text style={[styles.numeric, styles.amount]}>{line.unitPrice}</Text>
              <Text style={[styles.numeric, styles.amount]}>{line.total}</Text>
            </View>
          ))}
        </View>
        <View style={styles.footer} wrap={false}>
          <Text style={styles.notes}>{quote.notes ?? ""}</Text>
          <View style={styles.totals}>
            <View style={styles.totalsBlock}>
              {quote.totals.map(([label, value]) => (
                <View key={label} style={styles.totalRow}>
                  <Text style={styles.totalLabel}>{label}</Text>
                  <Text style={styles.totalValue}>{value}</Text>
                </View>
              ))}
            </View>
            <View style={styles.grandTotal}>
              <Text style={styles.grandTotalLabel}>{quote.total[0]}</Text>
              <Text style={styles.grandTotalValue}>{quote.total[1]}</Text>
            </View>
          </View>
        </View>
      </Page>
    </Document>
  );
}

export const renderQuotePdf = (quote: QuoteDocument): Promise<Blob> => pdf(<QuotePdfDocument quote={quote} />).toBlob();
