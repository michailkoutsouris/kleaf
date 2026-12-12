// An appointment confirmation the owner hands the customer, as a letter (see
// printed-document.ts), worded in a document language from document-wording
// like every customer letter, its date and time in the business's format
// (Business.documentLocale) like every document. Appointment times are
// wall-clock times in the business time zone, so they print as stored.
import { fileName } from "@/shared/file-name";
import { formatDocumentDate, formatDocumentTime } from "@/shared/document-format";
import { labelValue } from "@/lib/i18n";
import type { LetterDocument } from "@/lib/printed-document";
import { documentWording } from "@/shared/document-wording";
import type { Language } from "@/shared/i18n-core";

export function appointmentConfirmation({
  appointment,
  topic,
  staff,
  location,
  business,
  addressee,
  language,
  locale,
}: {
  appointment: { publicId: string; scheduledStart: string; customerName?: string | null; customerEmail?: string | null };
  topic?: string;
  staff?: string;
  location?: string;
  business?: string;
  /** Who the greeting addresses when not the appointment's customer label: a business's contact person. */
  addressee?: string | null;
  /** The letter's language: the business document language unless the owner picks another. */
  language: Language;
  /** The business's date and number format (Business.documentLocale). */
  locale: string;
}): LetterDocument {
  const wording = documentWording(language);
  const words = wording.appointment;
  const [day, time = ""] = appointment.scheduledStart.split("T");
  const date = formatDocumentDate(day, locale);
  const name = addressee?.trim() || appointment.customerName?.trim();
  const greeting = name ? wording.email.greeting(name) : undefined;
  const message = words.confirmed;
  const details = (
    [
      [words.topic, topic],
      [words.date, date],
      [words.time, time && formatDocumentTime(time.slice(0, 5), locale)],
      [words.staff, staff],
      [words.location, location],
    ] as Array<[string, string | undefined]>
  ).filter((detail): detail is [string, string] => Boolean(detail[1]?.trim()));
  const title = words.title;
  return {
    layout: "letter",
    title,
    author: business?.trim(),
    heading: business?.trim() || undefined,
    greeting,
    paragraphs: [message],
    details,
    fileName: fileName(`${title} ${appointment.publicId}`, "pdf"),
    to: appointment.customerEmail?.trim() ?? "",
    subject: `${title} · ${date}`,
    body: [
      ...(greeting ? [greeting, ""] : []),
      message,
      "",
      ...details.map(([label, value]) => labelValue(label, value, language)),
      ...(business?.trim() ? ["", business.trim()] : []),
    ].join("\n"),
  };
}
