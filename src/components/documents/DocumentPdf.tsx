// A printed document as a PDF, built in the window with @react-pdf/renderer
// from the one document layout (document-layout.tsx). Loaded on demand, so the
// PDF library stays out of the app's first load.
import { Document, Page, Path, Svg, View, type Styles } from "@react-pdf/renderer";
import type { ReactNode } from "react";

import { DocumentLayout, type DocumentPrimitives, type StyleProp } from "@/components/documents/document-layout";
import { LABEL, PAPER } from "@/components/documents/paper";
import { renderPdfBlob, Text } from "@/components/documents/pdf-fonts";
import type { PrintedDocument } from "@/lib/printed-document";

// The paper style sheet is react-pdf's own style shape; drop the falsy entries of a list.
const style = (value: StyleProp | undefined) => [value].flat().filter(Boolean) as Styles[string][];

/**
 * Keeps a block whole on one page, as the browser's `break-inside: avoid` does: one taller than a page goes on to the
 * next, where react-pdf's own `wrap={false}` cuts it off and prints the page over itself. The second empty view asks for
 * room for all that follows it in here; the first is there because react-pdf turns the page only after something.
 */
const Whole = ({ children }: { children: ReactNode }) => (
  <View>
    <View />
    <View minPresenceAhead={Infinity} />
    {children}
  </View>
);

const PDF: DocumentPrimitives = {
  Page: ({ label, style: value, children }) => (
    <Page size={label ? [LABEL.width, LABEL.height] : "A4"} style={style(value)}>
      {children}
    </Page>
  ),
  View: ({ style: value, wrap, ...props }) => {
    const view = <View style={style(value)} {...props} />;
    return wrap === false ? <Whole>{view}</Whole> : view;
  },
  Text: ({ style: value, ...props }) => <Text style={style(value)} {...props} />,
  Bars: ({ path, style: value }) => (
    <Svg viewBox={`0 0 ${LABEL.bars.width} ${LABEL.bars.height}`} style={style(value)}>
      <Path d={path} fill={PAPER.label} />
    </Svg>
  ),
};

function DocumentPdf({ document }: { document: PrintedDocument }) {
  return (
    <Document title={document.title} author={document.author || "kleaf"}>
      <DocumentLayout document={document} ui={PDF} />
    </Document>
  );
}

export const renderDocumentPdf = (document: PrintedDocument): Promise<Blob> => renderPdfBlob(<DocumentPdf document={document} />);
