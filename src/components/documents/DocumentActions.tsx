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
import { downloadBlob } from "@/lib/download";
import { desktop, desktopErrorText } from "@/lib/desktop";
import { mailtoUrl } from "@/shared/mailto";
import { succeeded } from "@/shared/desktop-contract";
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
        description: error instanceof Error ? error.message : t("Something went wrong. Please try again."),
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
        // The dev web build has no desktop shell: download the PDF and open the draft in the browser's mail handler.
        if (!desktop) {
          downloadBlob(fileName, pdf);
          window.location.href = mailtoUrl({ to, subject, body });
          return;
        }
        const reply = await desktop.emailDraft({ fileName, to, subject, body, data: new Uint8Array(await pdf.arrayBuffer()) });
        if (!succeeded(reply)) throw new Error(desktopErrorText(reply.body));
        if (reply.body.saved) toast({ title: t("The document was saved and a draft opened in your mail app.") });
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

/** The button group. `label` names it for assistive technology; the section it sits in shows its title. */
export function DocumentActions({ document, label }: { document: PrintedDocument; label: string }) {
  const { busy, savePdf, emailDraft, print, sheet } = useDocumentActions();
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      <Button type="button" variant="outline" onClick={() => void savePdf(document)} loading={busy?.action === "pdf"} disabled={busy !== null}>
        <DownloadIcon />
        {t("Save PDF")}
      </Button>
      <Button type="button" variant="outline" onClick={() => void emailDraft(document)} loading={busy?.action === "email"} disabled={busy !== null}>
        <EnvelopeIcon />
        {t("Email draft")}
      </Button>
      <Button type="button" variant="outline" onClick={() => void print(document)} disabled={busy !== null}>
        <PrinterIcon />
        {t("Print")}
      </Button>
      {sheet}
    </div>
  );
}
