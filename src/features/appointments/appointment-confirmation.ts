// An appointment confirmation the owner hands the customer, as a letter (see
// printed-document.ts). Appointment times are wall-clock times in the business time zone,
// shown in the computer's formats.
import { formatDate } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import type { LetterDocument } from "@/lib/printed-document";

export function appointmentConfirmation({
  appointment,
  topic,
  staff,
  location,
  business,
  addressee,
}: {
  appointment: { publicId: string; scheduledStart: string; customerName?: string | null; customerEmail?: string | null };
  topic?: string;
  staff?: string;
  location?: string;
  business?: string;
  /** Who the greeting addresses when not the appointment's customer label: a business's contact person. */
  addressee?: string | null;
}): LetterDocument {
  const start = new Date(appointment.scheduledStart);
  const date = formatDate(start, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const name = addressee?.trim() || appointment.customerName?.trim();
  const greeting = name ? t("Hello {{name}},", { name }) : undefined;
  const message = t("Your appointment is confirmed.");
  const details = (
    [
      [t("Appointment topic"), topic],
      [t("Date"), date],
      [t("Time"), formatDate(start, { hour: "2-digit", minute: "2-digit" })],
      [t("Staff member"), staff],
      [t("Location"), location],
    ] as Array<[string, string | undefined]>
  ).filter((detail): detail is [string, string] => Boolean(detail[1]?.trim()));
  const title = t("Appointment confirmation");
  return {
    layout: "letter",
    title,
    author: business?.trim(),
    heading: business?.trim() || undefined,
    greeting,
    paragraphs: [message],
    details,
    fileName: `${title} ${appointment.publicId}.pdf`,
    to: appointment.customerEmail?.trim() ?? "",
    subject: `${title} · ${date}`,
    body: [
      ...(greeting ? [greeting, ""] : []),
      message,
      "",
      ...details.map(([label, value]) => labelValue(label, value)),
      ...(business?.trim() ? ["", business.trim()] : []),
    ].join("\n"),
  };
}
