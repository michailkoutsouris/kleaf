// An appointment confirmation the owner hands the customer: saved as a PDF,
// sent as an email draft from their own mail app, or printed. The app sends
// nothing. Appointment times are wall-clock times in the business time zone,
// shown in the computer's formats.
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";

export type AppointmentConfirmation = {
  title: string;
  business?: string;
  greeting?: string;
  message: string;
  details: Array<[label: string, value: string]>;
  fileName: string;
  to: string;
  subject: string;
  body: string;
};

export function appointmentConfirmation({
  appointment,
  topic,
  staff,
  location,
  business,
}: {
  appointment: { publicId: string; scheduledStart: string; customerName?: string | null; customerEmail?: string | null };
  topic?: string;
  staff?: string;
  location?: string;
  business?: string;
}): AppointmentConfirmation {
  const start = new Date(appointment.scheduledStart);
  const date = formatDate(start, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const name = appointment.customerName?.trim();
  const greeting = name ? t("Hello {{name}},").replace("{{name}}", name) : undefined;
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
    title,
    business: business?.trim() || undefined,
    greeting,
    message,
    details,
    fileName: `${title} ${appointment.publicId}.pdf`,
    to: appointment.customerEmail?.trim() ?? "",
    subject: `${title} · ${date}`,
    body: [
      ...(greeting ? [greeting, ""] : []),
      message,
      "",
      ...details.map(([label, value]) => `${label}: ${value}`),
      ...(business?.trim() ? ["", business.trim()] : []),
    ].join("\n"),
  };
}
