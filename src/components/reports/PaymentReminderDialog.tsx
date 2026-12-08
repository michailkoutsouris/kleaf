// A payment reminder the owner hands the customer: the local service prepares
// its text (receivables.getReminder, a read that writes nothing) in the chosen
// document language, and the owner opens it as an email draft in their own
// mail app or prints it as a letter. The app sends nothing.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { EnvelopeIcon, PrinterIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { desktop, desktopErrorText, mailtoHref, type KleafDesktop } from "@/lib/desktop";
import { getLanguage, t } from "@/lib/i18n";
import type { InvoiceLanguage } from "@/lib/invoices-storage";
import { api as rpc } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { DOCUMENT_LANGUAGE_OPTIONS } from "@/lib/invoice-format";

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

export function PaymentReminderDialog({
  customer,
  onClose,
  api = desktop,
}: {
  customer: { id: string; name: string };
  onClose: () => void;
  api?: KleafDesktop;
}) {
  const { toast } = useToast();
  const [language, setLanguage] = useState<InvoiceLanguage>(getLanguage());
  const [printing, setPrinting] = useState(false);
  const { data: reminder } = useRpcQuery<PaymentReminder>(rpc.receivables.getReminder, { customerId: customer.id, language });

  useEffect(() => {
    if (!printing) return;
    window.print(); // the letter below is on the page now
    setPrinting(false);
  }, [printing]);

  const emailDraft = async () => {
    if (!reminder) return;
    const draft = { to: reminder.to, subject: reminder.subject, body: reminder.body };
    // The dev web build has no desktop shell: the browser's mail handler takes the draft.
    if (!api) {
      window.location.href = mailtoHref(draft);
      return;
    }
    const reply = await api.emailDraft(draft);
    if (reply.status === 200) toast({ title: t("A draft opened in your mail app.") });
    else toast({ title: t("Couldn't open the email draft"), description: desktopErrorText(reply.body), variant: "destructive" });
  };

  return (
    <FormDialogShell open onClose={onClose} sensitive title={t("Payment reminder")} description={customer.name} allowDismiss>
      <div className="space-y-4">
        <Field>
          <FieldLabel>{t("Document language")}</FieldLabel>
          <Select value={language} onValueChange={(value) => setLanguage(value as InvoiceLanguage)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOCUMENT_LANGUAGE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {/* The letter as it will be sent or printed; its shape holds the place while it is prepared. */}
        <div className="kleaf-subpanel space-y-2 text-sm" aria-busy={!reminder || undefined}>
          {reminder ? (
            <>
              <p className="font-semibold">{reminder.subject}</p>
              <p className="whitespace-pre-wrap">{reminder.body}</p>
            </>
          ) : (
            <>
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </>
          )}
        </div>
      </div>
      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          <XIcon />
          {t("Close")}
        </Button>
        <Button type="button" variant="outline" onClick={() => setPrinting(true)} disabled={!reminder}>
          <PrinterIcon />
          {t("Print letter")}
        </Button>
        <Button type="submit" onClick={() => void emailDraft()} disabled={!reminder}>
          <EnvelopeIcon />
          {t("Email draft")}
        </Button>
      </FormDialogFooter>
      {printing && reminder
        ? createPortal(
            <article className="kleaf-print-only space-y-4 p-12 text-black">
              <p>{reminder.customerName}</p>
              <h1 className="text-xl font-semibold">{reminder.subject}</h1>
              <p className="whitespace-pre-wrap">{reminder.body}</p>
            </article>,
            document.body,
          )
        : null}
    </FormDialogShell>
  );
}
