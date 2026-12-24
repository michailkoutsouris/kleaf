// A printed document in the window: the preview, and the sheet the print path
// shows alone. It draws the one document layout with HTML, turning the paper
// style sheet's points into CSS `pt`, so it is the PDF at screen size.
import { createContext, useContext, type CSSProperties } from "react";

import { DocumentLayout, type DocumentPrimitives, type StyleProp } from "@/components/documents/document-layout";
import { LABEL, PAPER, type PaperStyle } from "@/components/documents/paper";
import type { PrintedDocument } from "@/lib/printed-document";
import { cn } from "@/lib/utils";

/** Style keys whose numbers are not lengths. */
const UNITLESS = new Set(["flex", "flexGrow", "flexShrink", "fontWeight", "lineHeight", "opacity"]);

const length = (value: string | number) => (typeof value === "number" ? `${value}pt` : value.replace(/^(\d+(?:\.\d+)?) /, "$1pt "));

/** react-pdf's style (unitless points, its paddingHorizontal shorthands, flex columns by default) as CSS. */
function css(style: StyleProp | undefined, base: CSSProperties = {}): CSSProperties {
  const out: Record<string, string | number> = { ...(base as Record<string, string | number>) };
  const flat: PaperStyle = Object.assign({}, ...[style].flat().filter(Boolean));
  for (const [key, value] of Object.entries(flat)) {
    const css = UNITLESS.has(key) ? value : length(value);
    if (key === "paddingHorizontal") Object.assign(out, { paddingLeft: css, paddingRight: css });
    else if (key === "paddingVertical") Object.assign(out, { paddingTop: css, paddingBottom: css });
    else out[key] = css;
  }
  return out as CSSProperties;
}

const InText = createContext(false);

const HTML: DocumentPrimitives = {
  Page: ({ label, style, children }) => (
    <div className={label ? "kleaf-label" : undefined} style={css(style, { display: "flex", flexDirection: "column", position: "relative" })}>{children}</div>
  ),
  View: ({ style, wrap, children }) => (
    <div style={css(style, { display: "flex", flexDirection: "column", ...(wrap === false ? { breakInside: "avoid" } : {}) })}>{children}</div>
  ),
  Text: function Text({ style, children }) {
    const inline = useContext(InText);
    return (
      <InText.Provider value>
        <span style={css(style, inline ? {} : { display: "block", whiteSpace: "pre-wrap" })}>{children}</span>
      </InText.Provider>
    );
  },
  Bars: ({ path, style }) => (
    <svg viewBox={`0 0 ${LABEL.bars.width} ${LABEL.bars.height}`} aria-hidden="true" style={css(style, { display: "block", flexShrink: 0 })}>
      <path d={path} fill={PAPER.label} />
    </svg>
  ),
};

export function DocumentSheet({ document, className }: { document: PrintedDocument; className?: string }) {
  return (
    // A label's width or an A4 page's; narrower on a printed page with margins.
    <article aria-label={document.title} className={cn("mx-auto w-full overflow-hidden", className)} style={{ maxWidth: `${document.layout === "labels" ? LABEL.width : 595}pt` }}>
      <DocumentLayout document={document} ui={HTML} />
    </article>
  );
}
