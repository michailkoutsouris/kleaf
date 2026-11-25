// Reads back the text a saved PDF draws, through each embedded font's ToUnicode
// map, and counts the glyphs no embedded font had: those drawn as the missing-
// glyph box (glyph 0, .notdef) or in a fallback font @react-pdf substitutes
// (a built-in PDF font, with no ToUnicode map and no glyphs beyond Latin-1).
// Enough for the PDFs the app writes with @react-pdf (Type0 fonts, Identity-H
// hex strings) and Chromium prints (one- or two-byte codes, Type3 and Type0
// fonts); not a general PDF parser.
import { inflateSync } from "node:zlib";

type PdfObject = { dict: string; stream?: Buffer };

function objects(pdf: Buffer) {
  const text = pdf.toString("latin1");
  const found = new Map<string, PdfObject>();
  for (const match of text.matchAll(/(\d+) 0 obj\b([\s\S]*?)endobj/g)) {
    const [, id, body] = match;
    const start = body.indexOf("stream");
    if (start < 0) {
      found.set(id, { dict: body });
      continue;
    }
    const bodyStart = match.index! + match[0].length - body.length - "endobj".length;
    const dataStart = bodyStart + start + "stream".length + (body[start + 6] === "\r" ? 2 : 1);
    const raw = pdf.subarray(dataStart, bodyStart + body.lastIndexOf("endstream"));
    const dict = body.slice(0, start);
    found.set(id, { dict, stream: /FlateDecode/.test(dict) ? inflateSync(raw, { finishFlush: 2 }) : raw });
  }
  return found;
}

const ref = (dict: string, key: string) => dict.match(new RegExp(`/${key}\\s+(\\d+) 0 R`))?.[1];
const utf16 = (hex: string) => Buffer.from(hex, "hex").swap16().toString("utf16le");

/** Code → text from a ToUnicode CMap (bfchar and bfrange, both forms), and its code width in hex digits. */
function toUnicode(cmap: string) {
  const map = new Map<number, string>();
  const width = cmap.match(/begincodespacerange\s*<([0-9a-f]+)>/i)?.[1].length ?? 4;
  for (const [, block] of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, cid, value] of block.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) map.set(parseInt(cid, 16), utf16(value));
  }
  for (const [, block] of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, from, to, values, start] of block.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:\[([^\]]*)\]|<([0-9a-f]+)>)/gi)) {
      const first = parseInt(from, 16);
      if (values) [...values.matchAll(/<([0-9a-f]+)>/gi)].forEach(([, value], i) => map.set(first + i, utf16(value)));
      else for (let code = first; code <= parseInt(to, 16); code++) map.set(code, String.fromCharCode(parseInt(start, 16) + code - first));
    }
  }
  return { map, width };
}

/** Every page's drawn text in order (no spacing), and how many glyphs were the missing-glyph box. */
export function pdfText(pdf: Buffer) {
  const all = objects(pdf);
  let text = "";
  let missing = 0;
  for (const page of [...all.values()].filter((o) => /\/Type\s*\/Page\b/.test(o.dict))) {
    const resources = all.get(ref(page.dict, "Resources") ?? "")?.dict ?? page.dict;
    const fontDict = resources.match(/\/Font\s*<<([\s\S]*?)>>/)?.[1] ?? "";
    const fonts = new Map(
      [...fontDict.matchAll(/\/(\S+)\s+(\d+) 0 R/g)].map(([, name, id]) => {
        const cmap = all.get(ref(all.get(id)!.dict, "ToUnicode") ?? "")?.stream?.toString("latin1");
        return [name, cmap ? toUnicode(cmap) : null];
      }),
    );
    const contents = all.get(ref(page.dict, "Contents") ?? "")?.stream?.toString("latin1") ?? "";
    let font: ReturnType<typeof toUnicode> | null = null;
    for (const [, name, shown] of contents.matchAll(/\/(\S+)\s+[\d.]+\s+Tf|(\[[^\]]*\]\s*TJ|<[0-9a-f]*>\s*Tj)/gi)) {
      if (name) font = fonts.get(name) ?? null;
      for (const [, hex] of (shown ?? "").matchAll(/<([0-9a-f]+)>/gi)) {
        if (!font) {
          missing += hex.length / 2; // one byte per glyph in a built-in font
          continue;
        }
        for (const code of hex.match(new RegExp(`.{${font.width}}`, "g")) ?? []) {
          if (parseInt(code, 16) === 0) missing++;
          text += font.map.get(parseInt(code, 16)) ?? "";
        }
      }
    }
  }
  return { text, missing };
}
