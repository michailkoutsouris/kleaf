// A printed document as a PDF, built in the window with @react-pdf/renderer
// from the one document layout (document-layout.tsx). Loaded on demand, so the
// PDF library stays out of the app's first load.
import { Document, Page, Path, Svg, View, type Styles } from "@react-pdf/renderer";

import { DocumentLayout, type DocumentPrimitives, type StyleProp } from "@/components/documents/document-layout";
import { LABEL, PAPER } from "@/components/documents/paper";
import { renderPdfBlob, Text } from "@/components/documents/pdf-fonts";
import type { PrintedDocument } from "@/lib/printed-document";

// The paper style sheet is react-pdf's own style shape; drop the falsy entries of a list.
const style = (value: StyleProp | undefined) => [value].flat().filter(Boolean) as Styles[string][];

const PDF: DocumentPrimitives = {
  Page: ({ label, style: value, children }) => (
    <Page size={label ? [LABEL.width, LABEL.height] : "A4"} style={style(value)}>
      {children}
    </Page>
  ),
  View: ({ style: value, ...props }) => <View style={style(value)} {...props} />,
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
