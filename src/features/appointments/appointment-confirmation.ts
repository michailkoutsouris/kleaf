// An appointment confirmation the owner hands the customer, as a letter (see
// printed-document.ts), worded in a document language from document-wording
// like every customer letter. Appointment times are wall-clock times in the
// business time zone, shown in the computer's formats.
import { fileName } from "@/shared/file-name";
import { DAY_HEADING, TIME, formatDate } from "@/lib/formats";
import { labelValue } from "@/lib/i18n";
import { currentLanguage } from "@/lib/preferences";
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
  language = currentLanguage(),
}: {
  appointment: { publicId: string; scheduledStart: string; customerName?: string | null; customerEmail?: string | null };
  topic?: string;
  staff?: string;
  location?: string;
  business?: string;
  /** Who the greeting addresses when not the appointment's customer label: a business's contact person. */
  addressee?: string | null;
  /** The letter's language: the interface's unless the caller picks another. */
  language?: Language;
}): LetterDocument {
  const wording = documentWording(language);
  const words = wording.appointment;
  const start = new Date(appointment.scheduledStart);
  const date = formatDate(start, DAY_HEADING);
  const name = addressee?.trim() || appointment.customerName?.trim();
  const greeting = name ? wording.email.greeting(name) : undefined;
  const message = words.confirmed;
  const details = (
    [
      [words.topic, topic],
      [words.date, date],
      [words.time, formatDate(start, TIME)],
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
