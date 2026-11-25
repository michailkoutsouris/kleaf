// An email draft for the person's own mail app: the main process opens a
// mailto draft and, when a document goes with it, first saves the document
// where the person chooses in a native dialog and reveals it afterwards, so it
// can be attached. The app sends nothing.

export type EmailDraft = { to: string; subject: string; body: string; fileName?: string; data?: Uint8Array };

const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const MAX_TEXT = 10_000;
// One plain address: no characters that would start another mailto field.
const ADDRESS = /^[^\s@?&#,;:%<>"]+@[^\s@?&#,;:%<>"]+$/;

/**
 * The window's draft, checked: short text and, with a document, a PDF's bytes
 * and a file name with any folder taken off. A file name with no bytes is dropped.
 */
export function parseEmailDraft(value: unknown): EmailDraft | null {
  const draft = value as Partial<Record<keyof EmailDraft, unknown>> | null;
  if (!draft) return null;
  const texts = [draft.to, draft.subject, draft.body];
  if (!texts.every((text): text is string => typeof text === "string" && text.length <= MAX_TEXT)) return null;
  const [to, subject, body] = texts;
  const text = { to: ADDRESS.test(to.trim()) ? to.trim() : "", subject, body };
  if (draft.data === undefined) return text;
  if (!(draft.data instanceof Uint8Array) || draft.data.byteLength > MAX_DOCUMENT_BYTES) return null;
  if (typeof draft.fileName !== "string" || draft.fileName.length > MAX_TEXT) return null;
  const name = draft.fileName.split(/[\\/]/).pop()!.replace(/[:*?"<>|\p{Cc}]/gu, " ").trim() || "document";
  return { fileName: name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`, data: draft.data, ...text };
}

const encode = (text: string) => encodeURIComponent(text.replace(/\r?\n/g, "\r\n"));

export const mailtoUrl = ({ to, subject, body }: Pick<EmailDraft, "to" | "subject" | "body">) =>
  `mailto:${to}?subject=${encode(subject)}&body=${encode(body)}`;
