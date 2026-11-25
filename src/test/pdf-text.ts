// Reads back what a PDF from @react-pdf/renderer draws, for tests: the fonts
// its text uses, the text itself (each glyph mapped back through its font's
// ToUnicode table) and how many glyphs were drawn as the font's "missing
// glyph" box. Enough of the PDF format for pdfkit's output only: plain
// objects, Flate streams with a direct /Length, Identity-H fonts.
import { inflateSync } from "node:zlib";

type PdfObject = { dict: string; stream?: Buffer };

function objects(bytes: Uint8Array) {
  const raw = Buffer.from(bytes);
  const text = raw.toString("latin1");
  const found = new Map<string, PdfObject>();
  const header = /(\d+) 0 obj\b/g;
  for (let match = header.exec(text); match; match = header.exec(text)) {
    const start = match.index + match[0].length;
    const streamAt = text.indexOf("stream", start);
    const endAt = text.indexOf("endobj", start);
    if (streamAt === -1 || streamAt > endAt) {
      found.set(match[1], { dict: text.slice(start, endAt) });
      continue;
    }
    const dict = text.slice(start, streamAt);
    const length = Number(/\/Length (\d+)(?! \d+ R)/.exec(dict)?.[1]);
    const dataAt = streamAt + "stream".length + (text[streamAt + 6] === "\r" ? 2 : 1);
    const data = raw.subarray(dataAt, dataAt + length);
    found.set(match[1], { dict, stream: /\/FlateDecode/.test(dict) ? inflateSync(data) : data });
    header.lastIndex = text.indexOf("endobj", dataAt + length);
  }
  return found;
}

const hexToText = (hex: string) => String.fromCodePoint(...(hex.match(/.{4}/g) ?? []).map((unit) => parseInt(unit, 16)));

/** A ToUnicode CMap as glyph code → text. */
function toUnicode(cmap: string) {
  const map = new Map<number, string>();
  for (const [, block] of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, code, unicode] of block.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(parseInt(code, 16), hexToText(unicode));
  }
  for (const [, block] of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, from, , targets] of block.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]*)\]/g)) {
      [...targets.matchAll(/<([0-9a-fA-F]+)>/g)].forEach(([, unicode], i) => map.set(parseInt(from, 16) + i, hexToText(unicode)));
    }
  }
  return map;
}

export function readPdf(bytes: Uint8Array) {
  const all = objects(bytes);
  const deref = (ref: string | undefined) => (ref ? all.get(ref) : undefined);
  const fontsByName = new Map<string, { baseFont: string; cmap: Map<number, string> }>();
  for (const { dict } of all.values()) {
    for (const [, entries] of dict.matchAll(/\/Font\s*<<([^>]*)>>/g)) {
      for (const [, name, ref] of entries.matchAll(/\/(\S+)\s+(\d+) 0 R/g)) {
        const font = deref(ref)!.dict;
        const cmap = deref(/\/ToUnicode (\d+) 0 R/.exec(font)?.[1])?.stream?.toString("latin1") ?? "";
        fontsByName.set(name, { baseFont: /\/BaseFont \/(\S+)/.exec(font)?.[1] ?? "", cmap: toUnicode(cmap) });
      }
    }
  }

  let text = "";
  let missingGlyphs = 0;
  const used = new Set<string>();
  for (const { dict, stream } of all.values()) {
    if (!stream || /\/(Type|Subtype)|\/Length1/.test(dict)) continue; // page content streams carry only /Length and /Filter
    let font: { baseFont: string; cmap: Map<number, string> } | undefined;
    for (const [, name, shown] of stream.toString("latin1").matchAll(/\/(\S+)\s+[\d.]+\s+Tf|(\[[^\]]*\]\s*TJ|<[0-9a-fA-F]*>\s*Tj)/g)) {
      if (name) {
        font = fontsByName.get(name);
        if (font) used.add(font.baseFont);
        continue;
      }
      for (const [, hex] of shown.matchAll(/<([0-9a-fA-F]*)>/g)) {
        for (const code of (hex.match(/.{4}/g) ?? []).map((unit) => parseInt(unit, 16))) {
          if (code === 0) missingGlyphs++;
          text += font?.cmap.get(code) ?? "�";
        }
      }
      text += " ";
    }
  }
  return { fonts: [...used], text, missingGlyphs };
}

// Reads back the text a saved PDF draws, through each embedded font's ToUnicode
// map, and counts the glyphs no embedded font had: those drawn as the missing-
// glyph box (glyph 0, .notdef) or in a fallback font @react-pdf substitutes
// (a built-in PDF font, with no ToUnicode map and no glyphs beyond Latin-1).
// Enough for the PDFs the app writes with @react-pdf (Type0 fonts, Identity-H
// hex strings) and Chromium prints (one- or two-byte codes, Type3 and Type0
// fonts); not a general PDF parser.

function pageObjects(pdf: Buffer) {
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
function cmapWithWidth(cmap: string) {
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
  const all = pageObjects(pdf);
  let text = "";
  let missing = 0;
  for (const page of [...all.values()].filter((o) => /\/Type\s*\/Page\b/.test(o.dict))) {
    const resources = all.get(ref(page.dict, "Resources") ?? "")?.dict ?? page.dict;
    const fontDict = resources.match(/\/Font\s*<<([\s\S]*?)>>/)?.[1] ?? "";
    const fonts = new Map(
      [...fontDict.matchAll(/\/(\S+)\s+(\d+) 0 R/g)].map(([, name, id]) => {
        const cmap = all.get(ref(all.get(id)!.dict, "ToUnicode") ?? "")?.stream?.toString("latin1");
        return [name, cmap ? cmapWithWidth(cmap) : null];
      }),
    );
    const contents = all.get(ref(page.dict, "Contents") ?? "")?.stream?.toString("latin1") ?? "";
    let font: ReturnType<typeof cmapWithWidth> | null = null;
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
