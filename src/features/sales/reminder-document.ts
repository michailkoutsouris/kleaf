// A payment reminder as a letter (see printed-document.ts). The local service
// writes its text (receivables.getReminder, a read that writes nothing) in the
// chosen document language; this only lays it out.
import { fileName } from "@/shared/file-name";
import type { Language } from "@/shared/i18n-core";
import { type LetterDocument } from "@/lib/printed-document";

/** What receivables.getReminder prepares. */
export type PaymentReminder = {
  customerId: string;
  customerName: string;
  to: string;
  /** What is owed, one amount per currency. */
  owed: Array<{ currency: string | null; amount: number }>;
  language: Language;
  subject: string;
  body: string;
};

export const reminderDocument = (reminder: PaymentReminder): LetterDocument => ({
  layout: "letter",
  title: reminder.subject,
  heading: reminder.customerName,
  paragraphs: [reminder.body],
  details: [],
  fileName: fileName(reminder.subject, "pdf"),
  to: reminder.to,
  subject: reminder.subject,
  body: reminder.body,
});
