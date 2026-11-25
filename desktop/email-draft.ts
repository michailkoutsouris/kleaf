// An email draft for the person's own mail app: the main process saves the
// document where the person chooses in a native dialog, opens a mailto draft
// and reveals the saved file so it can be attached. The app sends nothing.

export type EmailDraft = { fileName: string; data: Uint8Array; to: string; subject: string; body: string };

const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const MAX_TEXT = 10_000;
// One plain address: no characters that would start another mailto field.
const ADDRESS = /^[^\s@?&#,;:%<>"]+@[^\s@?&#,;:%<>"]+$/;

/** The window's draft, checked: a PDF's bytes, short text, and a file name with any folder taken off. */
export function parseEmailDraft(value: unknown): EmailDraft | null {
  const draft = value as Partial<Record<keyof EmailDraft, unknown>> | null;
  if (!draft || !(draft.data instanceof Uint8Array) || draft.data.byteLength > MAX_DOCUMENT_BYTES) return null;
  const texts = [draft.fileName, draft.to, draft.subject, draft.body];
  if (!texts.every((text): text is string => typeof text === "string" && text.length <= MAX_TEXT)) return null;
  const [fileName, to, subject, body] = texts;
  const name = fileName.split(/[\\/]/).pop()!.replace(/[:*?"<>|\p{Cc}]/gu, " ").trim() || "document";
  return {
    fileName: name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`,
    data: draft.data,
    to: ADDRESS.test(to.trim()) ? to.trim() : "",
    subject,
    body,
  };
}

const encode = (text: string) => encodeURIComponent(text.replace(/\r?\n/g, "\r\n"));

export const mailtoUrl = ({ to, subject, body }: Pick<EmailDraft, "to" | "subject" | "body">) =>
  `mailto:${to}?subject=${encode(subject)}&body=${encode(body)}`;
