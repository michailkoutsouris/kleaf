// An invoice as it prints, inside a form dialog: the document with the
// business's bank payment block, its language (changed here, where the result
// shows) and Save PDF. The Invoicing page's preview and the step after a
// record is invoiced (InvoiceDraftDialog) both show it.
import { useState, type ReactNode } from "react";

import { useDocumentActions } from "@/components/documents/DocumentActions";
import { DocumentLanguageSelect } from "@/components/documents/DocumentLanguageSelect";
import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { Button } from "@/components/ui/button";
import { FormDialogFooter } from "@/components/ui/form-dialog-shell";
import { DownloadIcon } from "@/components/ui/phosphor-icons";
import { useBusiness, useSettings } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import { errorToast } from "@/lib/errors";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import type { Language } from "@/shared/i18n-core";

import { invoiceDocument } from "./invoice-document";
import { updateInvoiceLanguage, type InvoiceRecord } from "./invoices-storage";

export function InvoicePreview({
  invoice,
  onSaved,
  children,
}: {
  invoice: InvoiceRecord;
  /** The invoice as saved after a language change. */
  onSaved: (invoice: InvoiceRecord) => void;
  /** More footer actions, after Save PDF. */
  children?: ReactNode;
}) {
  const { data: settings } = useSettings();
  const documents = useDocumentActions();
  const [savingLanguage, setSavingLanguage] = useState(false);
  const { documentLocale } = useBusiness();
  const printed = invoiceDocument(invoice, settings?.payment ?? null, documentLocale);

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
      <FormDialogFooter
        leading={
          <div className="mr-auto w-40">
            <DocumentLanguageSelect value={invoice.language} onChange={(value) => void changeLanguage(value)} aria-label={t("Invoice language")} disabled={savingLanguage} />
          </div>
        }
        cancel="Close"
      >
        <Button
          type={children ? "button" : "submit"}
          variant={children ? "outline" : undefined}
          onClick={() => void documents.savePdf(printed)}
          loading={documents.busy?.fileName === printed.fileName}
        >
          <DownloadIcon />
          {t("Save PDF")}
        </Button>
        {children}
      </FormDialogFooter>
    </>
  );
}
