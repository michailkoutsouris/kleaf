// A payment reminder as a letter (see printed-document.ts). The local service
// writes its text (receivables.getReminder, a read that writes nothing) in the
// chosen document language; this only lays it out.
import type { InvoiceLanguage } from "@/lib/invoices-storage";
import { pdfFileName, type LetterDocument } from "@/lib/printed-document";

/** What receivables.getReminder prepares. */
export type PaymentReminder = {
  customerId: string;
  customerName: string;
  to: string;
  outstanding: number;
  currency: string | null;
  language: InvoiceLanguage;
  subject: string;
  body: string;
};

export const reminderDocument = (reminder: PaymentReminder): LetterDocument => ({
  layout: "letter",
  title: reminder.subject,
  author: "kleaf",
  heading: reminder.customerName,
  paragraphs: [reminder.body],
  details: [],
  fileName: pdfFileName(reminder.subject),
  to: reminder.to,
  subject: reminder.subject,
  body: reminder.body,
});
