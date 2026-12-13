// Report → PDF export, with the documents' fonts and paper palette
// (src/components/documents/): a component tree rendered to a Blob in the
// window, then downloaded. Each report is one Page — charts drawn as horizontal
// bars using plain Views (width ∝ value), vector and robust (no canvas). A
// single call can render several reports (one Page each) into one document.
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import { DOCUMENT_FONT, renderPdfBlob } from "@/components/documents/pdf-fonts";
import { PAPER } from "@/components/documents/paper";
import { downloadBlob } from "@/lib/download";
import { formatNumber } from "@/lib/formats";

const styles = StyleSheet.create({
  page: { padding: 36, fontFamily: DOCUMENT_FONT, fontSize: 10, color: PAPER.ink },
  title: { fontSize: 18, fontWeight: 700 },
  generated: { fontSize: 9, color: PAPER.muted, marginTop: 2 },
  metaBox: { marginTop: 12, padding: 10, backgroundColor: PAPER.faint, borderRadius: 4 },
  metaRow: { flexDirection: "row", marginBottom: 2 },
  metaLabel: { width: 90, color: PAPER.muted },
  metaValue: { flex: 1, fontWeight: 700 },
  sectionTitle: { fontSize: 11, fontWeight: 700, marginTop: 18, marginBottom: 8 },
  barRow: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  barLabel: { width: 150, paddingRight: 8 },
  barTrack: { flex: 1, height: 12, backgroundColor: PAPER.track, borderRadius: 3 },
  barFill: { height: 12, backgroundColor: PAPER.accent, borderRadius: 3 },
  barValue: { width: 90, textAlign: "right", fontWeight: 700 },
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: PAPER.ink, paddingBottom: 4, marginBottom: 2 },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: PAPER.faint, paddingVertical: 3 },
  cellGroup: { flex: 1 },
  cellValue: { width: 110, textAlign: "right" },
  cellCount: { width: 70, textAlign: "right", color: PAPER.muted },
  totalRow: { flexDirection: "row", marginTop: 6, paddingTop: 4, borderTopWidth: 1, borderTopColor: PAPER.ink },
  footer: { position: "absolute", bottom: 24, left: 36, right: 36, fontSize: 8, color: PAPER.muted, textAlign: "center" },
});

interface ReportPdfRow {
  label: string;
  value: number;
  display: string;
  count: number;
}
export interface ReportPdfSection {
  title: string;
  generatedAt: string;
  meta: Array<{ label: string; value: string }>;
  groupHeader: string;
  valueHeader: string;
  rows: ReportPdfRow[];
  totalDisplay: string;
  recordsLabel: string;
  totalLabel: string;
}

function ReportSection(section: ReportPdfSection) {
  const maxValue = Math.max(1, ...section.rows.map((r) => Math.abs(r.value)));
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.title}>{section.title}</Text>
      <Text style={styles.generated}>{section.generatedAt}</Text>

      <View style={styles.metaBox}>
        {section.meta.map((m, i) => (
          <View style={styles.metaRow} key={i}>
            <Text style={styles.metaLabel}>{m.label}</Text>
            <Text style={styles.metaValue}>{m.value}</Text>
          </View>
        ))}
      </View>

      {section.rows.length > 0 ? (
        <>
          <Text style={styles.sectionTitle}>{section.valueHeader}</Text>
          {section.rows.slice(0, 30).map((r, i) => (
            <View style={styles.barRow} key={i} wrap={false}>
              <Text style={styles.barLabel}>{r.label}</Text>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${Math.max(1, (Math.abs(r.value) / maxValue) * 100)}%` }]} />
              </View>
              <Text style={styles.barValue}>{r.display}</Text>
            </View>
          ))}

          <Text style={styles.sectionTitle}>{`${section.groupHeader} · ${section.valueHeader}`}</Text>
          <View style={styles.th}>
            <Text style={styles.cellGroup}>{section.groupHeader}</Text>
            <Text style={styles.cellValue}>{section.valueHeader}</Text>
            <Text style={styles.cellCount}>{section.recordsLabel}</Text>
          </View>
          {section.rows.map((r, i) => (
            <View style={styles.tr} key={i} wrap={false}>
              <Text style={styles.cellGroup}>{r.label}</Text>
              <Text style={styles.cellValue}>{r.display}</Text>
              <Text style={styles.cellCount}>{formatNumber(r.count)}</Text>
            </View>
          ))}
          <View style={styles.totalRow}>
            <Text style={styles.cellGroup}>{section.totalLabel}</Text>
            <Text style={[styles.cellValue, { fontWeight: 700 }]}>{section.totalDisplay}</Text>
            <Text style={styles.cellCount} />
          </View>
        </>
      ) : null}

      <Text style={styles.footer} fixed>
        kleaf
      </Text>
    </Page>
  );
}

function ReportPdfDocument({ sections }: { sections: ReportPdfSection[] }) {
  return <Document title={sections[0]?.title ?? "Report"}>{sections.map((s, i) => <ReportSection key={i} {...s} />)}</Document>;
}

export async function downloadReportPdf(sections: ReportPdfSection[], filename: string): Promise<void> {
  downloadBlob(filename, await renderPdfBlob(<ReportPdfDocument sections={sections} />));
}
