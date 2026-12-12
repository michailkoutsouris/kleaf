// A payment reminder as a letter (see printed-document.ts), worded here from
// the facts receivables.getReminder returns (a read that writes nothing), in
// the chosen document language, its amounts in the business's format
// (Business.documentLocale), like every customer letter.
import { formatDocumentMoney } from "@/shared/document-format";
import { documentWording } from "@/shared/document-wording";
import { fileName } from "@/shared/file-name";
import type { Language } from "@/shared/i18n-core";
import type { RpcResult } from "@/lib/rpc-api";
import { type LetterDocument } from "@/lib/printed-document";

export function reminderDocument(
  reminder: RpcResult<"receivables.getReminder">,
  language: Language,
  /** The business's date and number format (Business.documentLocale). */
  locale: string,
): LetterDocument {
  const wording = documentWording(language).reminder;
  // One amount per currency: what is owed in two currencies is never added up.
  const amount = reminder.owed.map((total) => formatDocumentMoney(total.amount, total.currency, locale)).join(" + ");
  const subject = wording.subject(amount);
  const body = wording.body(reminder.customerName, amount);
  return {
    layout: "letter",
    title: subject,
    heading: reminder.customerName,
    paragraphs: [body],
    details: [],
    fileName: fileName(subject, "pdf"),
    to: reminder.to,
    subject,
    body,
  };
}
