// The look of every printed document, in one place: the paper palette and the
// one style sheet both renderers draw from (DocumentSheet in the window and on
// paper, DocumentPdf as the PDF). Lengths are points on an A4 page, which the
// sheet keeps as `pt`, so the preview is the PDF at screen size. Plain objects:
// react-pdf takes them as styles, and the sheet turns them into CSS.

/** Paper is white whatever the app's theme; the accent is the app's (--accent, paper.test.ts checks it). */
export const PAPER = {
  page: "#ffffff",
  ink: "#171717",
  body: "#404040",
  soft: "#525252",
  muted: "#737373",
  rule: "#e5e5e5",
  faint: "#f5f5f5",
  track: "#f0f0f0",
  stamp: "#dc2626",
  /** Labels are pure black: a label printer has no greys, and would break any other colour up into dots. */
  label: "#000000",
  accent: "hsl(144.9122807, 78.8018433%, 57.4509804%)",
} as const;

const MM = 72 / 25.4;

/**
 * A label printer's page: 50 x 30 mm. Its bars stand on a grid 0.25 mm fine:
 * two dots of a common 203 dpi label printer, so every edge falls on a dot.
 */
export const LABEL = { width: 50 * MM, height: 30 * MM, bars: { width: 200, height: 45 } } as const;

/** The family both renderers set; pdf-fonts.ts registers it for the PDF, documents.css for the sheet. */
export const DOCUMENT_FONT = "Noto Sans";

export type PaperStyle = Record<string, string | number>;

const rule = `1 solid ${PAPER.rule}`;
const gutter = 13;

export const PAPER_STYLES = {
  page: { backgroundColor: PAPER.page, color: PAPER.ink, fontFamily: DOCUMENT_FONT, fontSize: 9 },
  letterPage: { padding: 48, fontSize: 11 },

  notice: { borderBottom: rule, fontWeight: 700, paddingHorizontal: gutter, paddingVertical: 6, textAlign: "center" },
  header: { borderBottom: rule, paddingHorizontal: gutter, paddingVertical: 25 },
  title: { fontSize: 32, lineHeight: 1 },

  facts: { borderBottom: rule, flexDirection: "row", minHeight: 96 },
  factsBlock: { borderRight: rule, paddingHorizontal: gutter, paddingVertical: 17, width: 185 },
  factRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 9 },
  factLabel: { color: PAPER.muted, fontSize: 8.5 },
  factValue: { color: PAPER.body, fontSize: 8.5, width: 70 },
  factsBlank: { borderRight: rule, flexGrow: 1 },
  badge: { alignItems: "flex-end", justifyContent: "flex-end", paddingBottom: 10, paddingHorizontal: 10, width: 98 },
  badgeText: { fontSize: 15, fontWeight: 700, textAlign: "right" },

  parties: { borderBottom: rule, flexDirection: "row", minHeight: 104 },
  party: { flex: 1, paddingHorizontal: gutter, paddingVertical: 16 },
  partyDivider: { borderRight: rule },
  partyTitle: { color: PAPER.muted, fontSize: 11, marginBottom: 10 },
  partyName: { fontSize: 11, fontWeight: 700, marginBottom: 5 },
  partyLine: { color: PAPER.soft, fontSize: 8.5, lineHeight: 1.35, marginBottom: 3 },
  partyDetail: { color: PAPER.muted, fontSize: 8, lineHeight: 1.25, marginBottom: 2 },
  partyDetailLabel: { textTransform: "uppercase" },
  partyDetailValue: { color: PAPER.soft },

  // It grows to push the totals to the foot of the page; any taller at rest, and they no longer fit on the first one.
  items: { borderBottom: rule, flexGrow: 1, minHeight: 200 },
  row: { borderBottom: `1 solid ${PAPER.faint}`, flexDirection: "row", paddingHorizontal: gutter, paddingVertical: 11 },
  headRow: { borderBottom: rule, paddingVertical: 12 },
  headText: { fontSize: 11 },
  dateCell: { width: 76 },
  itemCell: { flex: 1 },
  quantityCell: { textAlign: "right", width: 50 },
  amountCell: { textAlign: "right", width: 76 },
  lineName: { fontWeight: 700 },
  lineNote: { color: PAPER.muted, fontSize: 7.5, lineHeight: 1.35, marginTop: 3 },
  figure: { color: PAPER.body, fontSize: 8.5 },

  footer: { flexDirection: "row", minHeight: 151 },
  footerDetails: { borderRight: rule, flex: 1, paddingHorizontal: gutter, paddingVertical: 14 },
  footerTotals: { flex: 1 },
  detailRow: { color: PAPER.muted, fontSize: 8, lineHeight: 1.45, marginBottom: 4 },
  detailValue: { color: PAPER.body },
  notes: { color: PAPER.soft, fontSize: 8, lineHeight: 1.45 },
  totals: { borderBottom: rule, paddingHorizontal: gutter, paddingVertical: 14 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  totalLabel: { color: PAPER.muted },
  totalValue: { color: PAPER.body },
  grandTotal: { alignItems: "center", borderBottom: rule, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: gutter, paddingVertical: 18 },
  grandTotalLabel: { color: PAPER.muted, fontSize: 11 },
  grandTotalValue: { fontSize: 17, fontWeight: 700 },
  words: { paddingHorizontal: gutter, paddingVertical: 14 },
  wordsLabel: { color: PAPER.muted, fontSize: 8, marginBottom: 10 },
  wordsValue: { color: PAPER.body },

  stampLayer: { alignItems: "center", bottom: 0, justifyContent: "center", left: 0, position: "absolute", right: 0, top: 0 },
  stamp: {
    border: `3 solid ${PAPER.stamp}`,
    color: PAPER.stamp,
    fontSize: 44,
    fontWeight: 700,
    letterSpacing: 6,
    opacity: 0.45,
    paddingHorizontal: 28,
    paddingVertical: 10,
    transform: "rotate(-24deg)",
  },

  // A little short of its page, so that rounding never starts another one.
  labelPage: { color: PAPER.label, height: LABEL.height - MM / 2, paddingTop: 4, textAlign: "center", width: LABEL.width },
  // Two lines at most.
  labelName: { fontSize: 8, height: 19.5, lineHeight: 1.2, overflow: "hidden", paddingHorizontal: 6 },
  labelPrice: { fontSize: 11, fontWeight: 700, height: 15, lineHeight: 1.2 },
  labelBars: { height: LABEL.bars.height * (MM / 4), width: LABEL.width },
  labelCode: { fontSize: 8, lineHeight: 1.2, marginTop: 1 },

  letterHeading: { fontSize: 12, fontWeight: 700, marginBottom: 24 },
  letterTitle: { fontSize: 18, fontWeight: 700, marginBottom: 16 },
  paragraph: { marginBottom: 10 },
  letterDetails: { backgroundColor: PAPER.faint, borderRadius: 4, marginTop: 8, padding: 12 },
  letterRow: { flexDirection: "row", marginBottom: 4 },
  letterLabel: { color: PAPER.muted, width: 140 },
  letterValue: { flex: 1, fontWeight: 700 },
} satisfies Record<string, PaperStyle>;
