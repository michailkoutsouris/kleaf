// The appointment confirmation's three ways to the customer: Save PDF (a
// download, which the desktop app saves through a native dialog), Email draft
// (the desktop app saves the PDF, opens a mailto draft and reveals the file)
// and Print (Chromium's print path, showing only the confirmation sheet).
// None of them sends anything from the app.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { Download, Loader2, Mail, Printer } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import type { AppointmentConfirmation } from "@/lib/appointment-confirmation";
import { downloadBlob } from "@/lib/csv-export";
import { desktop, desktopErrorText } from "@/lib/desktop";
import { t } from "@/lib/i18n";

const renderPdf = async (confirmation: AppointmentConfirmation) =>
  (await import("@/components/appointments/AppointmentConfirmationPdf")).renderAppointmentConfirmationPdf(confirmation);

/** The dev web build has no desktop shell: download the PDF and open the draft in the browser's mail handler. */
function browserEmailDraft(confirmation: AppointmentConfirmation, pdf: Blob) {
  downloadBlob(confirmation.fileName, pdf);
  const encode = (text: string) => encodeURIComponent(text.replace(/\n/g, "\r\n"));
  window.location.href = `mailto:${encodeURIComponent(confirmation.to)}?subject=${encode(confirmation.subject)}&body=${encode(confirmation.body)}`;
}

export function AppointmentConfirmationActions({ confirmation }: { confirmation: AppointmentConfirmation }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<"pdf" | "email" | null>(null);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!printing) return;
    window.print(); // the sheet below is on the page now
    setPrinting(false);
  }, [printing]);

  const run = async (kind: "pdf" | "email", work: (pdf: Blob) => Promise<void> | void) => {
    setBusy(kind);
    try {
      await work(await renderPdf(confirmation));
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : t("Something went wrong. Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const savePdf = () => run("pdf", (pdf) => downloadBlob(confirmation.fileName, pdf));

  const emailDraft = () =>
    run("email", async (pdf) => {
      if (!desktop) return browserEmailDraft(confirmation, pdf);
      const reply = await desktop.emailDraft({
        fileName: confirmation.fileName,
        data: new Uint8Array(await pdf.arrayBuffer()),
        to: confirmation.to,
        subject: confirmation.subject,
        body: confirmation.body,
      });
      if (reply.status !== 200) throw new Error(desktopErrorText(reply.body));
      if ((reply.body as { saved: boolean }).saved) {
        toast({ title: t("The confirmation was saved and a draft opened in your mail app.") });
      }
    });

  return (
    <div className="space-y-2 md:col-span-2" role="group" aria-label={confirmation.title}>
      <p className="korvin-eyebrow">{confirmation.title}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => void savePdf()} disabled={busy !== null}>
          {busy === "pdf" ? <Loader2 className="animate-spin" /> : <Download />}
          {t("Save PDF")}
        </Button>
        <Button type="button" variant="outline" onClick={() => void emailDraft()} disabled={busy !== null}>
          {busy === "email" ? <Loader2 className="animate-spin" /> : <Mail />}
          {t("Email draft")}
        </Button>
        <Button type="button" variant="outline" onClick={() => setPrinting(true)} disabled={busy !== null}>
          <Printer />
          {t("Print")}
        </Button>
      </div>
      {printing
        ? createPortal(
            <article className="korvin-print-only space-y-4 p-12 text-black">
              {confirmation.business ? <p className="font-semibold">{confirmation.business}</p> : null}
              <h1 className="text-2xl font-semibold">{confirmation.title}</h1>
              {confirmation.greeting ? <p>{confirmation.greeting}</p> : null}
              <p>{confirmation.message}</p>
              <dl className="grid grid-cols-[10rem_1fr] gap-y-1">
                {confirmation.details.map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="text-gray-600">{label}</dt>
                    <dd className="font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            </article>,
            document.body,
          )
        : null}
    </div>
  );
}
