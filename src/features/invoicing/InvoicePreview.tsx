// An invoice as it prints, inside a form dialog: the document with the
// business's bank payment block, its language (changed here, where the result
// shows) and the shared DocumentActions (Save PDF, Email draft, Print). The
// Invoicing page's preview and the step after a record is invoiced
// (InvoiceDraftDialog) both show it.
import { useState, type ReactNode } from "react";

import { DocumentActions } from "@/components/documents/DocumentActions";
import { DocumentLanguageSelect } from "@/components/documents/DocumentLanguageSelect";
import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { FieldSection } from "@/components/ui/field";
import { FormDialogFooter } from "@/components/ui/form-dialog-shell";
import { useBusiness, useSettings } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import { errorToast } from "@/lib/errors";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import type { Language } from "@/shared/i18n-core";

import { invoiceDocument } from "./invoice-document";
import { draftNotIssuedReason } from "./invoice-format";
import { updateInvoiceLanguage, type InvoiceRecord } from "./invoices-storage";

export function InvoicePreview({
  invoice,
  onSaved,
  children,
}: {
  invoice: InvoiceRecord;
  /** The invoice as saved after a language change. */
  onSaved: (invoice: InvoiceRecord) => void;
  /** More footer actions beside Close. */
  children?: ReactNode;
}) {
  const { data: settings } = useSettings();
  const [savingLanguage, setSavingLanguage] = useState(false);
  const { documentLocale } = useBusiness();
  const printed = invoiceDocument(invoice, settings?.payment ?? null, documentLocale);
  const notIssued = draftNotIssuedReason(invoice);

  const changeLanguage = async (language: Language) => {
    if (invoice.language === language) return;
    setSavingLanguage(true);
    try {
      onSaved(await updateInvoiceLanguage(invoice.publicId, invoice.version, language));
      toast({
        title: t("Invoice language updated"),
        description: t("The invoice language has been updated."),
        actions: [toastLinks.invoice(invoice.publicId)],
      });
    } catch (error) {
      errorToast(t("Couldn't update invoice language"), error);
    } finally {
      setSavingLanguage(false);
    }
  };

  return (
    <>
      <DocumentSheet document={printed} className="kleaf-frame shrink-0" />
      <FieldSection title={t("For the customer")} description={notIssued}>
        <DocumentActions label={t("For the customer")} document={printed} disabledReason={notIssued} />
      </FieldSection>
      <FormDialogFooter
        leading={
          <div className="mr-auto w-40">
            <DocumentLanguageSelect value={invoice.language} onChange={(value) => void changeLanguage(value)} aria-label={t("Invoice language")} disabled={savingLanguage} />
          </div>
        }
        cancel="Close"
      >
        {children}
      </FormDialogFooter>
    </>
  );
}
