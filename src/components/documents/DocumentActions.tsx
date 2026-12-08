// A document's three ways to the customer: Save PDF (a download, which the
// desktop app saves through a native dialog), Email draft (the desktop app
// saves the PDF, opens a mailto draft and reveals the file) and Print
// (Chromium's print path, showing only the document's sheet, its children).
// None of them sends anything from the app.
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { DownloadIcon, EnvelopeIcon, PrinterIcon } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { retryAction } from "@/lib/toast-actions";
import { downloadBlob } from "@/lib/csv-export";
import { blockedByDiscreetMode } from "@/lib/discreet-mode";
import { desktop, desktopErrorText, mailtoHref, succeeded } from "@/lib/desktop";
import { t } from "@/lib/i18n";

/** The PDF's file name and the email draft that goes with it. */
export type DocumentDraft = { fileName: string; to: string; subject: string; body: string };

export function DocumentActions({
  label,
  draft,
  renderPdf,
  savedMessage,
  hideLabel = false,
  children,
}: {
  label: string;
  /** The label names the group only: the section it sits in already shows it. */
  hideLabel?: boolean;
  draft: DocumentDraft;
  renderPdf: () => Promise<Blob>;
  /** The toast once the PDF is saved and the draft opened. */
  savedMessage: string;
  /** The printed sheet. */
  children: ReactNode;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<"pdf" | "email" | null>(null);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!printing) return;
    window.print(); // the sheet below is on the page now
    setPrinting(false);
  }, [printing]);

  const run = async (kind: "pdf" | "email", work: (pdf: Blob) => Promise<void> | void) => {
    if (blockedByDiscreetMode()) return;
    setBusy(kind);
    try {
      await work(await renderPdf());
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : t("Something went wrong. Please try again."),
        variant: "destructive",
        actions: [retryAction(() => void run(kind, work))],
      });
    } finally {
      setBusy(null);
    }
  };

  const savePdf = () => run("pdf", (pdf) => downloadBlob(draft.fileName, pdf));

  const emailDraft = () =>
    run("email", async (pdf) => {
      // The dev web build has no desktop shell: download the PDF and open the draft in the browser's mail handler.
      if (!desktop) {
        downloadBlob(draft.fileName, pdf);
        window.location.href = mailtoHref(draft);
        return;
      }
      const { fileName, to, subject, body } = draft;
      const reply = await desktop.emailDraft({ fileName, to, subject, body, data: new Uint8Array(await pdf.arrayBuffer()) });
      if (!succeeded(reply)) throw new Error(desktopErrorText(reply.body));
      if (reply.body.saved) toast({ title: savedMessage });
    });

  return (
    <div className="space-y-2 md:col-span-2" role="group" aria-label={label}>
      {hideLabel ? null : <p className="kleaf-eyebrow">{label}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => void savePdf()} loading={busy === "pdf"} disabled={busy !== null}>
          <DownloadIcon />
          {t("Save PDF")}
        </Button>
        <Button type="button" variant="outline" onClick={() => void emailDraft()} loading={busy === "email"} disabled={busy !== null}>
          <EnvelopeIcon />
          {t("Email draft")}
        </Button>
        <Button type="button" variant="outline" onClick={() => blockedByDiscreetMode() || setPrinting(true)} disabled={busy !== null}>
          <PrinterIcon />
          {t("Print")}
        </Button>
      </div>
      {printing ? createPortal(<article className="kleaf-print-only space-y-4 p-12 text-black">{children}</article>, document.body) : null}
    </div>
  );
}
