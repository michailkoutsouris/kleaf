// A payment reminder the owner hands the customer: worded in the chosen
// document language from what the customer owes (receivables.getReminder, a
// read that writes nothing), and saved as a letter, opened as an email draft in
// the owner's own mail app or printed (DocumentActions). The app sends nothing.
import { useMemo, useState } from "react";

import { DocumentActions } from "@/components/documents/DocumentActions";
import { DocumentLanguageSelect } from "@/components/documents/DocumentLanguageSelect";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { t } from "@/lib/i18n";
import { useBusiness } from "@/context/BusinessContext";
import type { Language } from "@/shared/i18n-core";
import { reminderDocument } from "./reminder-document";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

export function PaymentReminderDialog({ customer, onClose }: { customer: { id: string; name: string }; onClose: () => void }) {
  const { documentLanguage, documentLocale } = useBusiness();
  const [language, setLanguage] = useState<Language>(documentLanguage);
  const { data: owed } = useRpcQuery(api.receivables.getReminder, { customerId: customer.id });
  const reminder = useMemo(() => (owed ? reminderDocument(owed, language, documentLocale) : undefined), [owed, language, documentLocale]);

  return (
    <FormDialogShell open onClose={onClose} showsMoney title={t("Payment reminder")} description={customer.name} allowDismiss>
      <div className="space-y-4">
        <Field>
          <FieldLabel>{t("Document language")}</FieldLabel>
          <DocumentLanguageSelect value={language} onChange={setLanguage} />
        </Field>
        {/* The letter as it will be sent or printed; its shape holds the place while it is prepared. */}
        <div className="kleaf-subpanel space-y-2 text-sm">
          {reminder ? (
            <>
              <p className="font-semibold">{reminder.subject}</p>
              <p className="whitespace-pre-wrap">{reminder.body}</p>
            </>
          ) : (
            <LinesSkeleton count={3} />
          )}
        </div>
        {reminder ? <DocumentActions label={t("Payment reminder")} document={reminder} /> : null}
      </div>
      <FormDialogFooter cancel="Close" />
    </FormDialogShell>
  );
}
