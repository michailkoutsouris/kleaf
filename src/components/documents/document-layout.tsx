// Every printed document's one layout, written against three primitives so the
// window (DocumentSheet: HTML) and the PDF (DocumentPdf: react-pdf) draw the
// same thing from the same view model and style sheet.
import type { ReactNode } from "react";

import type { DocumentParty, DocumentRow, LabelsDocument, LetterDocument, PrintedDocument, SheetDocument } from "@/lib/printed-document";
import { PAPER_STYLES as S, type PaperStyle } from "@/components/documents/paper";

export type StyleProp = PaperStyle | Array<PaperStyle | false | null | undefined>;

export type DocumentPrimitives = {
  /** An A4 page, which goes on to the next, or one label. */
  Page: (props: { label?: boolean; style: StyleProp; children: ReactNode }) => ReactNode;
  /** `wrap={false}` keeps it whole on one page, unless it is taller than that. */
  View: (props: { style?: StyleProp; fixed?: boolean; wrap?: boolean; children?: ReactNode }) => ReactNode;
  /** Text inside Text runs inline. */
  Text: (props: { style?: StyleProp; fixed?: boolean; children?: ReactNode }) => ReactNode;
  /** A barcode's bars, a path on the LABEL.bars grid: boxes would be rounded to whole pixels, and thin bars lost. */
  Bars: (props: { path: string; style: StyleProp }) => ReactNode;
};

type Ui = { ui: DocumentPrimitives };

function Rows({ rows, ui: { Text } }: Ui & { rows: DocumentRow[] }) {
  return rows.map(([label, value]) => (
    <Text key={label} style={S.detailRow}>
      {label} <Text style={S.detailValue}>{value}</Text>
    </Text>
  ));
}

function Party({ party, divider, ui }: Ui & { party: DocumentParty; divider?: boolean }) {
  const { View, Text } = ui;
  return (
    <View style={[S.party, divider && S.partyDivider]}>
      <Text style={S.partyTitle}>{party.title}</Text>
      <Text style={S.partyName}>{party.name}</Text>
      {party.lines.map((line) => (
        <Text key={line} style={S.partyLine}>
          {line}
        </Text>
      ))}
      {party.details.map(([label, value]) => (
        <Text key={label} style={S.partyDetail}>
          <Text style={S.partyDetailLabel}>{label}</Text> <Text style={S.partyDetailValue}>{value}</Text>
        </Text>
      ))}
    </View>
  );
}

function Sheet({ document: doc, ui }: Ui & { document: SheetDocument }) {
  const { Page, View, Text } = ui;
  const { columns } = doc;
  return (
    <Page style={S.page}>
      {/* The validity notice it was issued with, on top of every page. */}
      {doc.notice ? (
        <Text style={S.notice} fixed>
          {doc.notice}
        </Text>
      ) : null}
      <View style={S.header}>
        <Text style={S.title}>{doc.title}</Text>
      </View>

      <View style={S.facts}>
        <View style={S.factsBlock}>
          {doc.facts.map(([label, value]) => (
            <View key={label} style={S.factRow}>
              <Text style={S.factLabel}>{label}</Text>
              <Text style={S.factValue}>{value}</Text>
            </View>
          ))}
        </View>
        <View style={S.factsBlank} />
        <View style={S.badge}>{doc.badge ? <Text style={S.badgeText}>{doc.badge}</Text> : null}</View>
      </View>

      <View style={S.parties}>
        {doc.parties.map((party, index) => (
          <Party key={party.title} party={party} divider={index < doc.parties.length - 1} ui={ui} />
        ))}
      </View>

      <View style={S.items}>
        <View style={[S.row, S.headRow]}>
          {columns.date ? <Text style={[S.headText, S.dateCell]}>{columns.date}</Text> : null}
          <Text style={[S.headText, S.itemCell]}>{columns.item}</Text>
          {columns.quantity ? <Text style={[S.headText, S.quantityCell]}>{columns.quantity}</Text> : null}
          {columns.unitPrice ? <Text style={[S.headText, S.amountCell]}>{columns.unitPrice}</Text> : null}
          {columns.total ? <Text style={[S.headText, S.amountCell]}>{columns.total}</Text> : null}
          {columns.amounts?.map((label) => (
            <Text key={label} style={[S.headText, S.amountCell]}>
              {label}
            </Text>
          ))}
        </View>
        {doc.lines.map((line, index) => (
          // A row of text alone (a job card's diagnosis) is long: it starts where it is and goes on to the next page.
          <View key={index} style={S.row} wrap={line.quantity === undefined && !line.amounts}>
            {columns.date ? <Text style={[S.figure, S.dateCell]}>{line.date}</Text> : null}
            <View style={S.itemCell}>
              <Text style={S.lineName}>{line.name}</Text>
              {line.notes.map((note) => (
                <Text key={note} style={S.lineNote}>
                  {note}
                </Text>
              ))}
            </View>
            {columns.quantity ? <Text style={[S.figure, S.quantityCell]}>{line.quantity}</Text> : null}
            {columns.unitPrice ? <Text style={[S.figure, S.amountCell]}>{line.unitPrice}</Text> : null}
            {columns.total ? <Text style={[S.figure, S.amountCell]}>{line.total}</Text> : null}
            {line.amounts?.map((amount, at) => (
              <Text key={at} style={[S.figure, S.amountCell]}>
                {amount}
              </Text>
            ))}
          </View>
        ))}
      </View>

      <View style={S.footer} wrap={false}>
        <View style={S.footerDetails}>
          <Rows rows={doc.details} ui={ui} />
          {doc.notes ? <Text style={S.notes}>{doc.notes}</Text> : null}
        </View>
        <View style={S.footerTotals}>
          {doc.totals.length ? (
            <View style={S.totals}>
              {doc.totals.map(([label, value]) => (
                <View key={label} style={S.totalRow}>
                  <Text style={S.totalLabel}>{label}</Text>
                  <Text style={S.totalValue}>{value}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {doc.total ? (
            <View style={S.grandTotal}>
              <Text style={S.grandTotalLabel}>{doc.total[0]}</Text>
              <Text style={S.grandTotalValue}>{doc.total[1]}</Text>
            </View>
          ) : null}
          {doc.words ? (
            <View style={S.words}>
              <Text style={S.wordsLabel}>{doc.words[0]}</Text>
              <Text style={S.wordsValue}>{doc.words[1]}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {doc.stamp ? (
        <View style={S.stampLayer} fixed>
          <Text style={S.stamp}>{doc.stamp}</Text>
        </View>
      ) : null}
    </Page>
  );
}

function Letter({ document: doc, ui: { Page, View, Text } }: Ui & { document: LetterDocument }) {
  return (
    <Page style={[S.page, S.letterPage]}>
      {doc.heading ? <Text style={S.letterHeading}>{doc.heading}</Text> : null}
      <Text style={S.letterTitle}>{doc.title}</Text>
      {[doc.greeting, ...doc.paragraphs].filter(Boolean).map((paragraph, index) => (
        <Text key={index} style={S.paragraph}>
          {paragraph}
        </Text>
      ))}
      {doc.details.length ? (
        <View style={S.letterDetails}>
          {doc.details.map(([label, value]) => (
            <View key={label} style={S.letterRow}>
              <Text style={S.letterLabel}>{label}</Text>
              <Text style={S.letterValue}>{value}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Page>
  );
}

function Labels({ document: doc, ui: { Page, View, Text, Bars } }: Ui & { document: LabelsDocument }) {
  return Array.from({ length: doc.copies }, (_, copy) => (
    <Page key={copy} label style={[S.page, S.labelPage]}>
      <View style={S.labelName}>
        <Text>{doc.name}</Text>
      </View>
      {doc.price ? <Text style={S.labelPrice}>{doc.price}</Text> : null}
      <Bars path={doc.bars} style={S.labelBars} />
      <Text style={S.labelCode}>{doc.code}</Text>
    </Page>
  ));
}

export function DocumentLayout({ document, ui }: Ui & { document: PrintedDocument }) {
  if (document.layout === "labels") return <Labels document={document} ui={ui} />;
  return document.layout === "letter" ? <Letter document={document} ui={ui} /> : <Sheet document={document} ui={ui} />;
}
