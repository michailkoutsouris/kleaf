import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import InvoicePreview from "@/components/invoicing/InvoicePreview";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel, FieldSection } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { XIcon, CheckIcon, FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { issueFailureToast } from "@/components/invoicing/issue-failure";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { getLanguage, t } from "@/lib/i18n";
import type {
  InvoiceLanguage,
  InvoicePaymentMethod,
  InvoiceRecord,
} from "@/lib/invoices-storage";
import { businessToday } from "@/lib/formats";
import { DOCUMENT_LANGUAGE_OPTIONS } from "@/lib/invoice-format";


type InvoiceDraftValues = {
  /** The owner's choice of invoice or receipt, when the dialog offers one. */
  kind?: "invoice" | "receipt";
  /** Saved unnumbered, to issue later. */
  draft: boolean;
  language: InvoiceLanguage;
  issueDate: string;
  dueDate?: string;
  notes?: string;
  paymentMethod?: InvoicePaymentMethod;
};

interface InvoiceDraftDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  sourceDetails?: Array<{ label: string; value: ReactNode }>;
  defaultPaymentMethod?: InvoicePaymentMethod;
  requirePaymentMethod?: boolean;
  /** Offers invoice or receipt, starting from this one (the customer's type calls for it). */
  documentKind?: "invoice" | "receipt";
  /** Offers Save draft beside Issue. */
  allowDraft?: boolean;
  onConfirm: (values: InvoiceDraftValues) => Promise<InvoiceRecord>;
  onCreated?: (invoice: InvoiceRecord) => void;
}

const InvoiceDraftDialog = ({
  open,
  onClose,
  title,
  sourceDetails = [],
  defaultPaymentMethod = "cash",
  requirePaymentMethod = false,
  documentKind,
  allowDraft = false,
  onConfirm,
  onCreated,
}: InvoiceDraftDialogProps) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  // Which of the two saves is running: its button shows it.
  const [submitting, setSubmitting] = useState<"draft" | "issue" | null>(null);
  const [createdInvoice, setCreatedInvoice] = useState<InvoiceRecord | null>(
    null,
  );
  const [language, setLanguage] = useState<InvoiceLanguage>("el");
  const [issueDate, setIssueDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] =
    useState<InvoicePaymentMethod>(defaultPaymentMethod);
  const [kind, setKind] = useState(documentKind);

  useEffect(() => {
    if (!open) return;
    setCreatedInvoice(null);
    setSubmitting(null);
    setLanguage(getLanguage());
    setIssueDate(businessToday());
    setDueDate("");
    setNotes("");
    setPaymentMethod(defaultPaymentMethod);
    setKind(documentKind);
  }, [defaultPaymentMethod, documentKind, open]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void submit(false);
  };

  const submit = async (draft: boolean) => {
    if (!issueDate) {
      toast({
        title: t("Couldn't create invoice"),
        description: t("Issue date is required."),
        variant: "destructive",
      });
      return;
    }
    setSubmitting(draft ? "draft" : "issue");
    try {
      const invoice = await onConfirm({
        ...(kind ? { kind } : {}),
        draft,
        language,
        issueDate,
        dueDate: dueDate || undefined,
        notes: notes.trim() || undefined,
        paymentMethod: requirePaymentMethod ? paymentMethod : undefined,
      });
      setCreatedInvoice(invoice);
      onCreated?.(invoice);
      toast({
        title: draft ? t("Draft saved") : t("Invoice created"),
        description: draft
          ? t("Issue it from Invoicing once it is ready.")
          : t("The invoice has been created successfully."),
          actions: [toastLinks.invoice(invoice.publicId)],
      });
    } catch (error) {
      toast(issueFailureToast(t("Couldn't create invoice"), error));
    } finally {
      setSubmitting(null);
    }
  };

  const handleViewInvoice = () => {
    if (!createdInvoice) return;
    navigate(`/operations/invoicing?invoice=${createdInvoice.publicId}`);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <FormDialogShell sensitive
        title={createdInvoice ? (createdInvoice.documentNumber ? t("Invoice created") : t("Draft saved")) : title}
        description={createdInvoice ? t("The invoice is ready for preview and download.") : undefined}
        contentClassName={createdInvoice ? "sm:max-w-4xl" : "sm:max-w-3xl"}
        bodyClassName={createdInvoice ? "gap-4" : undefined}
        confirmation={!createdInvoice}
        scrollBody={!createdInvoice}
      >
        {createdInvoice ? (
          <>
            <InvoicePreview invoice={createdInvoice} scale="compact" />
            <FormDialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                <XIcon />
                {t("Close")}
              </Button>
              <Button type="button" onClick={handleViewInvoice}>
                <CheckIcon />
                {t("View invoice")}
              </Button>
            </FormDialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            {sourceDetails.length ? (
              <FieldSection title={t("Source")}>
                <dl className="grid gap-x-6 gap-y-2 text-control sm:grid-cols-2">
                  {sourceDetails.map((detail) => (
                    <div key={detail.label} className="flex min-w-0 items-baseline justify-between gap-3">
                      <dt className="shrink-0 text-muted-foreground">{detail.label}</dt>
                      <dd className="truncate font-medium">{detail.value}</dd>
                    </div>
                  ))}
                </dl>
              </FieldSection>
            ) : null}

            <FieldSection title={t("Document")}>
              <div className="grid gap-4 md:grid-cols-2">
                {kind ? (
                  <Field>
                    <FieldLabel>{t("Document")}</FieldLabel>
                    <Select value={kind} onValueChange={(value) => setKind(value as "invoice" | "receipt")}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="invoice">{t("Invoice")}</SelectItem>
                        <SelectItem value="receipt">{t("Receipt")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                ) : null}
                <Field>
                  <FieldLabel>{t("Invoice language")}</FieldLabel>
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
                <DatePickerField
                  valueType="string"
                  label={t("Issue date")}
                  value={issueDate}
                  onChange={setIssueDate}
                  required
                  placeholder={t("Pick a date")}
                />
                <DatePickerField
                  valueType="string"
                  label={t("Due date")}
                  value={dueDate}
                  onChange={setDueDate}
                  placeholder={t("Pick a date")}
                />
                {requirePaymentMethod ? (
                  <Field>
                    <FieldLabel>{t("Payment Method")}</FieldLabel>
                    <Select value={paymentMethod} onValueChange={(value) => setPaymentMethod(value as InvoicePaymentMethod)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">{t("Cash")}</SelectItem>
                        <SelectItem value="card">{t("Card")}</SelectItem>
                        <SelectItem value="transfer">{t("Transfer")}</SelectItem>
                        <SelectItem value="other">{t("Other")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                ) : null}
              </div>
            </FieldSection>

            <FieldSection title={t("Notes")}>
              <Field>
                <FieldLabel htmlFor="invoice-draft-notes" className="sr-only">{t("Notes")}</FieldLabel>
                <Textarea
                  id="invoice-draft-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  rows={2}
                  maxLength={2000}
                />
              </Field>
            </FieldSection>

            <FormDialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting !== null}>
                <XIcon />
                {t("Cancel")}
              </Button>
              {allowDraft ? (
                <Button
                  type="button"
                  variant="outline"
                  loading={submitting === "draft"} loadingLabel={t("Saving…")}
                  disabled={submitting !== null}
                  onClick={() => void submit(true)}
                >
                  <FloppyDiskIcon />
                  {t("Save draft")}
                </Button>
              ) : null}
              <Button type="submit" holdToConfirm holdLabel={allowDraft ? t("Hold to issue") : t("Hold to create invoice")}
                loading={submitting === "issue"} disabled={submitting !== null}>
                <CheckIcon />
              </Button>
            </FormDialogFooter>
          </form>
        )}
      </FormDialogShell>
    </Dialog>
  );
};

export default InvoiceDraftDialog;
