// A document's three ways to the customer, the same for every kind: Save PDF
// (a download, which the desktop app saves through a native dialog), Email
// draft (the desktop app saves the PDF, opens a mailto draft and reveals the
// file) and Print (Chromium's print path, showing only the document's sheet).
// None of them sends anything from the app. useDocumentActions is the logic,
// for a page that offers them from its own buttons and menus; DocumentActions
// is the button group.
import { useState } from "react";
import { createPortal, flushSync } from "react-dom";

import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { DOCUMENT_FONT } from "@/components/documents/paper";
import { Button } from "@/components/ui/button";
import { DownloadIcon, EnvelopeIcon, PrinterIcon } from "@/components/ui/phosphor-icons";
import { toast } from "@/lib/toast";
import { downloadBlob, openEmailDraft } from "@/lib/download";
import { errorText } from "@/lib/errors";
import { blockedByDiscreetMode } from "@/lib/discreet-mode";
import { t } from "@/lib/i18n";
import type { PrintedDocument } from "@/lib/printed-document";
import { retryAction } from "@/lib/toast-actions";

const renderPdf = async (document: PrintedDocument) => (await import("@/components/documents/DocumentPdf")).renderDocumentPdf(document);

type Busy = { action: "pdf" | "email"; fileName: string };

export function useDocumentActions() {
  const [busy, setBusy] = useState<Busy | null>(null);
  const [printing, setPrinting] = useState<PrintedDocument | null>(null);

  const run = async (action: Busy["action"], document: PrintedDocument, work: (pdf: Blob) => Promise<void> | void) => {
    if (blockedByDiscreetMode()) return;
    setBusy({ action, fileName: document.fileName });
    try {
      await work(await renderPdf(document));
    } catch (error) {
      toast({
        title: action === "pdf" ? t("Couldn't save the PDF") : t("Couldn't open the email draft"),
        description: errorText(error),
        variant: "destructive",
        actions: [retryAction(() => void run(action, document, work))],
      });
    } finally {
      setBusy(null);
    }
  };

  return {
    /** The document whose PDF is being prepared, and for what. */
    busy,
    savePdf: (document: PrintedDocument) => run("pdf", document, (pdf) => downloadBlob(document.fileName, pdf)),
    emailDraft: (document: PrintedDocument) =>
      run("email", document, async (pdf) => {
        const { fileName, to, subject, body } = document;
        const { saved } = await openEmailDraft({ fileName, to, subject, body }, pdf);
        if (saved) toast({ title: t("The document was saved and a draft opened in your mail app.") });
      }),
    print: async (document: PrintedDocument) => {
      if (blockedByDiscreetMode()) return;
      // The sheet is never on screen, so its block-display font may not have
      // loaded yet, and Chromium would print the text invisible.
      await Promise.all([400, 700].map((weight) => window.document.fonts?.load(`${weight} 9pt "${DOCUMENT_FONT}"`)));
      // The sheet is on the page while the print path reads it, and gone after.
      flushSync(() => setPrinting(document));
      window.print();
      setPrinting(null);
    },
    /** The print sheet: render it anywhere; it is portaled to the page's root. */
    sheet: printing ? createPortal(<DocumentSheet document={printing} className="kleaf-print-only" />, window.document.body) : null,
  };
}

/** One definition per customer-delivery action so DocumentActions and row menus share icons, labels and wording. */
export const DOCUMENT_ACTIONS = {
  pdf: {
    icon: DownloadIcon,
    label: "Save PDF",
  },
  email: {
    icon: EnvelopeIcon,
    label: "Email draft",
    description: "Save the PDF and open a draft in your mail app. Nothing is sent.",
  },
  print: {
    icon: PrinterIcon,
    label: "Print",
    description: "Print the document as its PDF shows it.",
  },
} as const;

/** The button group. `label` names it for assistive technology; the section it sits in shows its title. */
export function DocumentActions({
  document,
  label,
  disabledReason,
}: {
  document: PrintedDocument;
  label: string;
  /** When set (e.g. an unissued draft invoice), disables every action and explains why. */
  disabledReason?: string;
}) {
  const { busy, savePdf, emailDraft, print, sheet } = useDocumentActions();
  const disabled = Boolean(disabledReason) || busy !== null;
  const PdfIcon = DOCUMENT_ACTIONS.pdf.icon;
  const EmailIcon = DOCUMENT_ACTIONS.email.icon;
  const PrintIcon = DOCUMENT_ACTIONS.print.icon;
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      <Button
        type="button"
        variant="outline"
        onClick={() => void savePdf(document)}
        loading={busy?.action === "pdf"}
        disabled={disabled}
        title={disabledReason}
      >
        <PdfIcon />
        {t(DOCUMENT_ACTIONS.pdf.label)}
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => void emailDraft(document)}
        loading={busy?.action === "email"}
        disabled={disabled}
        title={disabledReason}
      >
        <EmailIcon />
        {t(DOCUMENT_ACTIONS.email.label)}
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => void print(document)}
        disabled={disabled}
        title={disabledReason}
      >
        <PrintIcon />
        {t(DOCUMENT_ACTIONS.print.label)}
      </Button>
      {sheet}
    </div>
  );
}
