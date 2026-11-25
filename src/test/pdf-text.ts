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
