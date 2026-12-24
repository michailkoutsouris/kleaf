// The PDFs' one font registration. Noto Sans is embedded, so Latin, Greek and
// Cyrillic names render; the window loads the bundled files from the app's own
// pages (tests point the sources at public/fonts: src/test/pdf-fonts.ts).
import { Font, pdf, Text as PlainText, type DocumentProps, type TextProps } from "@react-pdf/renderer";
import { Children, createElement, type PropsWithChildren, type ReactElement } from "react";

import { DOCUMENT_FONT } from "@/components/documents/paper";

Font.register({
  family: DOCUMENT_FONT,
  fonts: [
    { src: "/fonts/NotoSans-Regular.ttf", fontWeight: 400 },
    { src: "/fonts/NotoSans-Bold.ttf", fontWeight: 700 },
  ],
});

/**
 * Every PDF's text. Noto Sans has no minus sign (U+2212), which discounts and the amounts of many countries are
 * written with, and react-pdf would print nothing in its place: an en dash, which looks the same, stands in for it.
 */
export const Text = ({ children, ...props }: PropsWithChildren<TextProps>) =>
  createElement(PlainText, props, Children.map(children, (child) => (typeof child === "string" ? child.replaceAll("\u2212", "\u2013") : child)));

// fontkit caches glyphs by ID on the shared TTFFont; when TTFSubset embeds a
// compound glyph (e.g. Greek Ν built from Latin N), it calls getGlyph(component)
// with no code points, permanently caching codePoints: [] and dropping that
// letter from later PDFs' ToUnicode maps.
function clearFontGlyphCache() {
  for (const family of Object.values(Font.getRegisteredFonts())) {
    for (const source of family.sources) {
      const font = source.data as { _glyphs?: Record<number, unknown> } | null;
      if (font?._glyphs) font._glyphs = {};
    }
  }
}

let pending: Promise<unknown> = Promise.resolve();

export function renderPdfBlob(element: ReactElement<DocumentProps>): Promise<Blob> {
  const run = pending.then(async () => {
    clearFontGlyphCache();
    try {
      return await pdf(element).toBlob();
    } finally {
      clearFontGlyphCache();
    }
  });
  pending = run.catch(() => undefined);
  return run;
}

export { DOCUMENT_FONT };
