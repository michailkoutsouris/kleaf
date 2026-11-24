// B.R.O. attachment layer (pure logic — no R2/LLM): format resolution, block
// building (PDF/image/text/spreadsheet, base64, redacted persistence) and the
// tenant-isolation validation of attachment references.
import * as XLSX from "xlsx";
import {
  BRO_MAX_FILES_PER_MESSAGE,
  broKeyPrefix,
  broObjectKey,
  buildAttachmentBlocks,
  resolveUploadKind,
  validateAttachmentRequest,
} from "../src/bro/attachments";

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed += 1;
};

const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

// ── format resolution ───────────────────────────────────────────────────────
const kind = (mime: string, name: string) => resolveUploadKind(mime, name)?.kind ?? null;
check("pdf resolves", kind("application/pdf", "a.pdf") === "pdf");
check("png resolves", kind("image/png", "a.png") === "image");
check("jpg ext → image/jpeg canonical", resolveUploadKind("", "a.jpg")?.canonicalMime === "image/jpeg");
check("xlsx resolves to spreadsheet", kind("application/octet-stream", "sheet.xlsx") === "spreadsheet");
check("xls resolves to spreadsheet", kind("application/vnd.ms-excel", "old.xls") === "spreadsheet");
check("csv resolves to text", kind("text/csv", "data.csv") === "text");
// Browsers mislabel .csv as application/vnd.ms-excel — extension must win.
check("csv mislabeled as ms-excel → text (ext wins)", kind("application/vnd.ms-excel", "data.csv") === "text");
check("txt/md resolve to text", kind("", "notes.txt") === "text" && kind("", "readme.md") === "text");
check("octet-stream + no ext → null", kind("application/octet-stream", "file") === null);
check("docx rejected (unsupported)", kind("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "doc.docx") === null);
check("mime-only pdf (no ext) resolves", kind("application/pdf", "scan") === "pdf");

// ── block building ──────────────────────────────────────────────────────────
const { modelBlocks, persistBlocks } = buildAttachmentBlocks([
  { key: "bro/org1/a", name: "receipt.pdf", mime: "application/pdf", size: 8, bytes: bytes("%PDF-1.4") },
  { key: "bro/org1/b", name: "photo.png", mime: "image/png", size: 3, bytes: bytes("png") },
]);

check("pdf → document block", modelBlocks[0].type === "document");
check("pdf document titled", (modelBlocks[0] as any).title === "receipt.pdf");
check("pdf base64 source", (modelBlocks[0] as any).source.type === "base64" && (modelBlocks[0] as any).source.media_type === "application/pdf");
check("pdf base64 round-trips", atob((modelBlocks[0] as any).source.data) === "%PDF-1.4");
check("image → image block", modelBlocks[1].type === "image" && (modelBlocks[1] as any).source.media_type === "image/png");
check("persist blocks are text markers", persistBlocks.every((b) => b.type === "text"));
check("persist marker names the file, not the payload", (persistBlocks[0] as any).text.includes("receipt.pdf") && !(persistBlocks[0] as any).text.includes(btoa("%PDF-1.4")));

// ── text file → text-document block ─────────────────────────────────────────
const csvText = "SKU,Name,Qty\nA-1,Widget,5\n";
const { modelBlocks: textBlocks } = buildAttachmentBlocks([
  { key: "bro/org1/c", name: "items.csv", mime: "text/plain", size: csvText.length, bytes: bytes(csvText) },
]);
check("csv → text-document block", textBlocks[0].type === "document" && (textBlocks[0] as any).source.type === "text");
check("csv text is passed through verbatim", (textBlocks[0] as any).source.data === csvText);

// ── spreadsheet → SheetJS → CSV text block ──────────────────────────────────
const ws = XLSX.utils.aoa_to_sheet([["SKU", "Name", "Qty", "Price"], ["A-1", "Widget", 5, 2.5]]);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, "Inventory");
const xlsxBytes = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
const { modelBlocks: sheetBlocks } = buildAttachmentBlocks([
  { key: "bro/org1/d", name: "stock.xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size: xlsxBytes.byteLength, bytes: xlsxBytes },
]);
check("xlsx → text-document block", sheetBlocks[0].type === "document" && (sheetBlocks[0] as any).source.type === "text");
const sheetData = (sheetBlocks[0] as any).source.data as string;
check("xlsx converted to CSV rows", sheetData.includes("SKU,Name,Qty,Price") && sheetData.includes("A-1,Widget,5,2.5"));
check("xlsx sheet name is labelled", sheetData.includes("# Sheet: Inventory"));

// ── resilience: a broken file never aborts the turn ─────────────────────────
// SheetJS is lenient (salvages junk bytes as text rather than throwing); the
// try/catch fallback note only fires on a genuine throw (e.g. encrypted file).
// Either way the turn must get a usable block, never an exception.
let badThrew = false;
let badBlocks: any[] = [];
try {
  badBlocks = buildAttachmentBlocks([
    { key: "bro/org1/e", name: "corrupt.xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size: 3, bytes: bytes("not-a-real-xlsx") },
  ]).modelBlocks;
} catch {
  badThrew = true;
}
check("broken spreadsheet never throws", !badThrew);
check("broken spreadsheet still yields a block", badBlocks.length === 1 && (badBlocks[0].type === "document" || badBlocks[0].type === "text"));

// ── reference validation (tenant boundary) ──────────────────────────────────
const orgA = "orgA";
const ok = validateAttachmentRequest([{ key: `${broKeyPrefix(orgA)}abc`, name: "x.pdf" }], orgA);
check("own-org key accepted", ok.ok === true && (ok as any).keys.length === 1);

const cross = validateAttachmentRequest([{ key: "bro/orgB/abc", name: "x.pdf" }], orgA);
check("cross-org key rejected", cross.ok === false);

const traversal = validateAttachmentRequest([{ key: `bro/${orgA}/../orgB/abc`, name: "x.pdf" }], orgA);
check("traversal rejected", traversal.ok === false);

const foreign = validateAttachmentRequest([{ key: "avatars/whatever", name: "x.pdf" }], orgA);
check("non-bro key rejected", foreign.ok === false);

const tooMany = validateAttachmentRequest(
  Array.from({ length: BRO_MAX_FILES_PER_MESSAGE + 1 }, (_, i) => ({ key: `${broKeyPrefix(orgA)}f${i}`, name: `f${i}` })),
  orgA,
);
check("file-count cap enforced", tooMany.ok === false);

const none = validateAttachmentRequest(undefined, orgA);
check("no attachments is fine", none.ok === true && (none as any).keys.length === 0);

check("object keys are org-prefixed", broObjectKey(orgA).startsWith(`bro/${orgA}/`));

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
