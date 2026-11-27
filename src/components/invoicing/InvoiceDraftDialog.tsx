import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import InvoicePreview from "@/components/invoicing/InvoicePreview";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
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
import { X, Check, Save } from "@/components/ui/phosphor-icons";
import { BUSINESS_PROFILE_PATH, issueFailureToast } from "@/components/invoicing/issue-failure";
import { useToast } from "@/hooks/use-toast";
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
  description?: string;
  sourceSummary?: ReactNode;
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
  description,
  sourceSummary,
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
  const [submitting, setSubmitting] = useState(false);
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
    setSubmitting(false);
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
    setSubmitting(true);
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
      });
    } catch (error) {
      toast(issueFailureToast(t("Couldn't create invoice"), error, () => navigate(BUSINESS_PROFILE_PATH)));
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewInvoice = () => {
    if (!createdInvoice) return;
    navigate(`/operations/invoicing?invoice=${createdInvoice.publicId}`);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <FormDialogShell
        module="invoicing"
        title={createdInvoice ? (createdInvoice.documentNumber ? t("Invoice created") : t("Draft saved")) : title}
        description={
          createdInvoice
            ? t("The invoice is ready for preview and download.")
            : description
        }
        contentClassName="sm:max-w-4xl"
        bodyClassName={createdInvoice ? "gap-4" : undefined}
        scrollBody={!createdInvoice}
      >
        {createdInvoice ? (
          <>
            <InvoicePreview invoice={createdInvoice} scale="compact" />
            <FormDialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                <X />
                {t("Close")}
              </Button>
              <Button type="button" onClick={handleViewInvoice}>
                <Check />
                {t("View invoice")}
              </Button>
            </FormDialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="grid gap-4 py-2">
              {sourceSummary ? (
                <div className="rounded-md border border-border bg-secondary/40 p-3 text-sm">
                  {sourceSummary}
                </div>
              ) : null}
              {sourceDetails.length ? (
                <dl className="grid gap-2 rounded-md border border-border bg-card p-3 text-sm md:grid-cols-2">
                  {sourceDetails.map((detail) => (
                    <div key={detail.label} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">
                        {detail.label}
                      </dt>
                      <dd className="truncate font-medium">{detail.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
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
                  <FieldLabel>
                    {t("Invoice language")}
                  </FieldLabel>
                  <Select
                    value={language}
                    onValueChange={(value) =>
                      setLanguage(value as InvoiceLanguage)
                    }
                  >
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
                {requirePaymentMethod ? (
                  <Field>
                    <FieldLabel>
                      {t("Payment Method")}
                    </FieldLabel>
                    <Select
                      value={paymentMethod}
                      onValueChange={(value) =>
                        setPaymentMethod(value as InvoicePaymentMethod)
                      }
                    >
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
              <div className="grid gap-4 md:grid-cols-2">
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
              </div>
              <Field>
                <FieldLabel>{t("Notes")}</FieldLabel>
                <Textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  rows={3}
                  maxLength={2000}
                />
              </Field>
            </div>
            <FormDialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={submitting}
              >
                <X />
                {t("Cancel")}
              </Button>
              {allowDraft ? (
                <Button type="button" variant="outline" disabled={submitting} onClick={() => void submit(true)}>
                  <Save />
                  {t("Save draft")}
                </Button>
              ) : null}
              <Button type="submit" disabled={submitting}>
                <Check />
                {submitting ? t("Creating...") : allowDraft ? t("Issue") : t("Create Invoice")}
              </Button>
            </FormDialogFooter>
          </form>
        )}
      </FormDialogShell>
    </Dialog>
  );
};

export default InvoiceDraftDialog;
