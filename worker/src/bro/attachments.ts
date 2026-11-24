// B.R.O. attachment handling. Uploaded business files (invoices, receipts,
// photos, price lists, inventory/customer exports) are stored in R2 under
// bro/<orgId>/… and turned into model content blocks on the turn they're
// attached. Persisted history keeps only a lightweight marker (name + key) —
// never the payload — so later turns don't replay megabytes of tokens.
//
// Claude reads PDFs and images natively, and text via a text-document block.
// It CANNOT read raw spreadsheet bytes, so .xlsx/.xls are converted to CSV text
// server-side (SheetJS) before the model sees them.
import type Anthropic from "@anthropic-ai/sdk";
import * as XLSX from "xlsx";

export const BRO_MAX_FILE_BYTES = 10 * 1024 * 1024; // 10MB per file
export const BRO_MAX_FILES_PER_MESSAGE = 5;
export const BRO_MAX_TOTAL_BYTES = 20 * 1024 * 1024; // per message
// Cap converted text so a huge sheet can't blow up the token budget.
const MAX_TEXT_CHARS = 120_000;

// ── accepted formats ────────────────────────────────────────────────────────
export type UploadKind = "pdf" | "image" | "text" | "spreadsheet";
const IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);
const SHEET_EXTS = new Set(["xlsx", "xls"]);
const TEXT_EXTS = new Set(["csv", "tsv", "txt", "md", "markdown", "json", "log"]);

const extOf = (name: string) => (name.split(".").pop() || "").toLowerCase();

/**
 * Resolve a file to a supported kind + the canonical mime we store, from its
 * filename and browser-declared mime. Extension wins (browsers mislabel CSV as
 * application/vnd.ms-excel and send octet-stream for many files), with the mime
 * as a fallback. Returns null for unsupported formats.
 */
export function resolveUploadKind(
  mime: string,
  name: string,
): { kind: UploadKind; canonicalMime: string } | null {
  const m = (mime || "").toLowerCase().split(";")[0].trim();
  const ext = extOf(name);
  // Extension-first for the formats browsers mislabel.
  if (ext === "pdf") return { kind: "pdf", canonicalMime: "application/pdf" };
  if (IMAGE_EXTS.has(ext)) return { kind: "image", canonicalMime: ext === "jpg" ? "image/jpeg" : `image/${ext}` };
  if (SHEET_EXTS.has(ext)) return { kind: "spreadsheet", canonicalMime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  if (TEXT_EXTS.has(ext)) return { kind: "text", canonicalMime: "text/plain" };
  // Mime fallback when there's no useful extension.
  if (m === "application/pdf") return { kind: "pdf", canonicalMime: "application/pdf" };
  if (IMAGE_MIMES.has(m)) return { kind: "image", canonicalMime: m };
  if (m.includes("spreadsheetml") || m === "application/vnd.ms-excel") return { kind: "spreadsheet", canonicalMime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  if (m.startsWith("text/") || m === "application/json" || m === "application/csv") return { kind: "text", canonicalMime: "text/plain" };
  return null;
}

/** Human list of what B.R.O. accepts, for error messages. */
export const BRO_ACCEPTED_HINT = "PDF, image (PNG/JPEG/WebP/GIF), spreadsheet (XLSX/XLS/CSV), or text (TXT/MD).";

export interface BroAttachmentMeta {
  key: string; // R2 object key (bro/<orgId>/<uuid>)
  name: string;
  mime: string;
  size: number;
}

export const broObjectKey = (orgId: string) => `bro/${orgId}/${crypto.randomUUID()}`;

/** The key prefix an org's attachments must live under (isolation check). */
export const broKeyPrefix = (orgId: string) => `bro/${orgId}/`;

const toBase64 = (bytes: ArrayBuffer): string => {
  const view = new Uint8Array(bytes);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < view.length; i += CHUNK) {
    binary += String.fromCharCode(...view.subarray(i, i + CHUNK));
  }
  return btoa(binary);
};

export interface LoadedAttachment extends BroAttachmentMeta {
  bytes: ArrayBuffer;
}

/** Read all sheets of an .xlsx/.xls file into labelled CSV text. */
function spreadsheetToText(bytes: ArrayBuffer, name: string): string {
  const wb = XLSX.read(new Uint8Array(bytes), { type: "array" });
  const parts: string[] = [];
  for (const sheetName of wb.SheetNames) {
    const csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheetName]).trim();
    if (csv) parts.push(`# Sheet: ${sheetName}\n${csv}`);
  }
  return parts.join("\n\n") || `(spreadsheet "${name}" is empty)`;
}

const clampText = (text: string): string =>
  text.length > MAX_TEXT_CHARS ? `${text.slice(0, MAX_TEXT_CHARS)}\n… (truncated)` : text;

/**
 * Turn one loaded file into the model content block that best represents it:
 * PDFs/images natively, text as a text-document, spreadsheets converted to CSV
 * text first (Claude can't read raw .xlsx bytes). Falls back to a plain note if
 * conversion fails so one bad file never aborts the whole turn.
 */
export function fileToModelBlock(file: {
  name: string;
  mime: string;
  bytes: ArrayBuffer;
}): Anthropic.ContentBlockParam {
  const resolved = resolveUploadKind(file.mime, file.name) ?? { kind: "text" as const, canonicalMime: "text/plain" };
  try {
    switch (resolved.kind) {
      case "pdf":
        return {
          type: "document",
          title: file.name,
          source: { type: "base64", media_type: "application/pdf", data: toBase64(file.bytes) },
        };
      case "image":
        return {
          type: "image",
          source: {
            type: "base64",
            media_type: resolved.canonicalMime as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
            data: toBase64(file.bytes),
          },
        };
      case "spreadsheet":
        return {
          type: "document",
          title: file.name,
          source: { type: "text", media_type: "text/plain", data: clampText(spreadsheetToText(file.bytes, file.name)) },
        };
      case "text":
      default:
        return {
          type: "document",
          title: file.name,
          source: { type: "text", media_type: "text/plain", data: clampText(new TextDecoder().decode(file.bytes)) },
        };
    }
  } catch (err) {
    return {
      type: "text",
      text: `[could not read attached file "${file.name}" (${resolved.kind}): ${
        err instanceof Error ? err.message : "unreadable"
      }. Ask the user to re-send it as a PDF or CSV.]`,
    };
  }
}

/**
 * Build the two views of an attachment set:
 * - modelBlocks: what the model sees THIS turn (document/image blocks).
 * - persistBlocks: what agent_messages stores (marker text only).
 */
export function buildAttachmentBlocks(files: LoadedAttachment[]): {
  modelBlocks: Anthropic.ContentBlockParam[];
  persistBlocks: Anthropic.ContentBlockParam[];
} {
  const modelBlocks: Anthropic.ContentBlockParam[] = [];
  const persistBlocks: Anthropic.ContentBlockParam[] = [];
  for (const file of files) {
    modelBlocks.push(fileToModelBlock(file));
    persistBlocks.push({
      type: "text",
      text: `[attached file: ${file.name} (${file.mime}, ${file.size} bytes, key ${file.key}) — content was provided to the assistant on this turn]`,
    });
  }
  return { modelBlocks, persistBlocks };
}

/** Validate client-declared attachments before touching R2. */
export function validateAttachmentRequest(
  attachments: Array<{ key?: unknown; name?: unknown }> | undefined,
  orgId: string,
): { ok: true; keys: Array<{ key: string; name: string }> } | { ok: false; error: string } {
  if (!attachments || attachments.length === 0) return { ok: true, keys: [] };
  if (attachments.length > BRO_MAX_FILES_PER_MESSAGE) {
    return { ok: false, error: `At most ${BRO_MAX_FILES_PER_MESSAGE} files per message.` };
  }
  const keys: Array<{ key: string; name: string }> = [];
  for (const a of attachments) {
    const key = String(a.key ?? "");
    const name = String(a.name ?? "file");
    // The org prefix is the tenant boundary — reject anything outside it
    // (including traversal attempts) before we ever hit the bucket.
    if (!key.startsWith(broKeyPrefix(orgId)) || key.includes("..")) {
      return { ok: false, error: "Invalid attachment reference." };
    }
    keys.push({ key, name });
  }
  return { ok: true, keys };
}
