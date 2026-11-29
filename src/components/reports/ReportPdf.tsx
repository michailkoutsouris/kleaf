// Report → PDF export. Reuses the app's @react-pdf/renderer machinery (same as
// the invoice PDF): a component tree rendered to a Blob in-browser, then
// downloaded via an anchor. Each report is one Page — charts drawn as horizontal
// bars using plain Views (width ∝ value), vector and robust (no canvas). Noto
// Sans is embedded so Greek renders. A single call can render several reports
// (one Page each) into one document.
import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
  pdf,
} from "@react-pdf/renderer";

Font.register({
  family: "Noto Sans",
  fonts: [
    { src: "/fonts/NotoSans-Regular.ttf", fontWeight: 400 },
    { src: "/fonts/NotoSans-Bold.ttf", fontWeight: 700 },
  ],
});

// The app's one accent (cobalt, --accent in the light theme).
const ACCENT = "#2468e8";
const colors = {
  text: "#171717",
  muted: "#737373",
  faint: "#f5f5f5",
  track: "#f0f0f0",
};

const styles = StyleSheet.create({
  page: { padding: 36, fontFamily: "Noto Sans", fontSize: 10, color: colors.text },
  title: { fontSize: 18, fontWeight: 700 },
  generated: { fontSize: 9, color: colors.muted, marginTop: 2 },
  metaBox: { marginTop: 12, padding: 10, backgroundColor: colors.faint, borderRadius: 4 },
  metaRow: { flexDirection: "row", marginBottom: 2 },
  metaLabel: { width: 90, color: colors.muted },
  metaValue: { flex: 1, fontWeight: 700 },
  sectionTitle: { fontSize: 11, fontWeight: 700, marginTop: 18, marginBottom: 8 },
  barRow: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  barLabel: { width: 150, paddingRight: 8 },
  barTrack: { flex: 1, height: 12, backgroundColor: colors.track, borderRadius: 3 },
  barFill: { height: 12, backgroundColor: ACCENT, borderRadius: 3 },
  barValue: { width: 90, textAlign: "right", fontWeight: 700 },
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.text, paddingBottom: 4, marginBottom: 2 },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.faint, paddingVertical: 3 },
  cellGroup: { flex: 1 },
  cellValue: { width: 110, textAlign: "right" },
  cellCount: { width: 70, textAlign: "right", color: colors.muted },
  totalRow: { flexDirection: "row", marginTop: 6, paddingTop: 4, borderTopWidth: 1, borderTopColor: colors.text },
  footer: { position: "absolute", bottom: 24, left: 36, right: 36, fontSize: 8, color: colors.muted, textAlign: "center" },
});

export interface ReportPdfRow {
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
              <Text style={styles.cellCount}>{r.count}</Text>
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
        LM Korvin
      </Text>
    </Page>
  );
}

export function ReportPdfDocument({ sections }: { sections: ReportPdfSection[] }) {
  return <Document title={sections[0]?.title ?? "Report"}>{sections.map((s, i) => <ReportSection key={i} {...s} />)}</Document>;
}

export async function downloadReportPdf(sections: ReportPdfSection[], filename: string): Promise<void> {
  const blob = await pdf(<ReportPdfDocument sections={sections} />).toBlob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
