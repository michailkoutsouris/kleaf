// The window loads the PDFs' bundled fonts from the app's own pages; a test in
// node reads the same files from disk. Import it before rendering a PDF.
import { Font } from "@react-pdf/renderer";
import { basename, join } from "node:path";

import { DOCUMENT_FONT } from "@/components/documents/pdf-fonts";

for (const source of Font.getRegisteredFonts()[DOCUMENT_FONT].sources) {
  source.src = join(process.cwd(), "public/fonts", basename(source.src as string));
}
