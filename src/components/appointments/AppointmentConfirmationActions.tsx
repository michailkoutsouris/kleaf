// The appointment confirmation's ways to the customer: Save PDF, Email draft
// and Print (DocumentActions), with the confirmation as the printed sheet.
import { DocumentActions } from "@/components/documents/DocumentActions";
import type { AppointmentConfirmation } from "@/lib/appointment-confirmation";
import { t } from "@/lib/i18n";

const renderPdf = async (confirmation: AppointmentConfirmation) =>
  (await import("@/components/appointments/AppointmentConfirmationPdf")).renderAppointmentConfirmationPdf(confirmation);

export function AppointmentConfirmationActions({ confirmation }: { confirmation: AppointmentConfirmation }) {
  return (
    <DocumentActions
      label={confirmation.title}
      draft={confirmation}
      renderPdf={() => renderPdf(confirmation)}
      savedMessage={t("The confirmation was saved and a draft opened in your mail app.")}
    >
      {confirmation.business ? <p className="font-semibold">{confirmation.business}</p> : null}
      <h1 className="text-2xl font-semibold">{confirmation.title}</h1>
      {confirmation.greeting ? <p>{confirmation.greeting}</p> : null}
      <p>{confirmation.message}</p>
      <dl className="grid grid-cols-[10rem_1fr] gap-y-1">
        {confirmation.details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-[#525252]">{label}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </DocumentActions>
  );
}
