// The PDFs' one font registration. Noto Sans is embedded, so Latin, Greek and
// Cyrillic names render; the window loads the bundled files from the app's own
// pages (tests point the sources at public/fonts: src/test/pdf-fonts.ts).
import { Font } from "@react-pdf/renderer";

import { DOCUMENT_FONT } from "@/components/documents/paper";

Font.register({
  family: DOCUMENT_FONT,
  fonts: [
    { src: "/fonts/NotoSans-Regular.ttf", fontWeight: 400 },
    { src: "/fonts/NotoSans-Bold.ttf", fontWeight: 700 },
  ],
});

export { DOCUMENT_FONT };
