// A payment reminder the owner hands the customer: the local service prepares
// its text (receivables.getReminder, a read that writes nothing) in the chosen
// document language, and the owner saves it as a letter, opens it as an email
// draft in their own mail app or prints it (DocumentActions). The app sends nothing.
import { useState } from "react";

import { DocumentActions } from "@/components/documents/DocumentActions";
import { DocumentLanguageSelect } from "@/components/invoicing/DocumentLanguageSelect";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { XIcon } from "@/components/ui/phosphor-icons";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { getLanguage, t } from "@/lib/i18n";
import type { InvoiceLanguage } from "@/lib/invoices-storage";
import { reminderDocument, type PaymentReminder } from "@/lib/reminder-document";
import { api as rpc } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

export function PaymentReminderDialog({ customer, onClose }: { customer: { id: string; name: string }; onClose: () => void }) {
  const [language, setLanguage] = useState<InvoiceLanguage>(getLanguage);
  const { data: reminder } = useRpcQuery<PaymentReminder>(rpc.receivables.getReminder, { customerId: customer.id, language });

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
        {reminder ? <DocumentActions label={t("Payment reminder")} document={reminderDocument(reminder)} /> : null}
      </div>
      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          <XIcon />
          {t("Close")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}
