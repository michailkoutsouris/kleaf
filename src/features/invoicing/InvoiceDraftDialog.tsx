// The one way a record is invoiced (a sale, a repair order, a rental as it
// closes, a vehicle as it is sold): the document's language, dates, payment
// method and notes, issued or saved as a draft, then the document as it
// prints. A source with questions of its own (the rental's return, the
// vehicle's buyer and price) asks them in `children`, above the document's.
import type { DocumentIssueKind } from "@/shared/vocabularies";
import { recordPath } from "@/lib/modules";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import { DocumentLanguageSelect } from "@/components/documents/DocumentLanguageSelect";
import { issueFailureToast } from "./issue-failure";
import { PAYMENT_METHOD } from "@/lib/payment-vocabularies";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { Field, FieldLabel, FieldRow, FieldSection, NotesSection, useFormFill, type FieldRegistry } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { CheckIcon, EyeIcon, FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/lib/toast";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { invoiceDisplayNumber, isDraftInvoice } from "./invoice-document";
import { InvoicePreview } from "./InvoicePreview";
import { DOCUMENT_ISSUE_KIND } from "./invoice-format";
import type { InvoiceRecord } from "./invoices-storage";
import type { PaymentMethod } from "@/shared/vocabularies";
import type { Language } from "@/shared/i18n-core";
import { toastLinks } from "@/lib/toast-actions";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { saleDocumentKind } from "@/shared/business-documents";

type InvoiceDraftValues = {
  /** The owner's choice of invoice or receipt. */
  kind: DocumentIssueKind;
  /** Saved unnumbered, to issue later. */
  draft: boolean;
  language: Language;
  issueDate: string;
  dueDate?: string;
  notes?: string;
  paymentMethod?: PaymentMethod;
};

interface InvoiceDraftDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  sourceDetails?: Array<{ label: string; value: ReactNode }>;
  /** The source's own questions, asked before the document's. */
  children?: ReactNode;
  /** The issue date the document starts from and follows (the sale's or return's day); today when none. */
  issueDate?: string;
  /** The payment method the document starts from; none for a source that records its own (a sale). */
  paymentMethod?: PaymentMethod;
  /** The customer the document is for: its type picks invoice or receipt to start from (saleDocumentKind); none is a walk-in. */
  customerId?: string | null;
  /** Their type, where the source says it itself: a customer deleted since is not read any more. */
  customerType?: string | null;
  quickAdd?: SidecarAction[];
  fields?: FieldRegistry;
  /** Creates the document; null when the source's own answers stopped it (it said why). */
  onConfirm: (values: InvoiceDraftValues) => Promise<MadeInvoice | null>;
}

/** The document the service answers with: `existed` when the sale had it already, and none was made. */
type MadeInvoice = InvoiceRecord & { existed?: true };

const outcomeTitle = (invoice: MadeInvoice) =>
  invoice.existed ? t("The sale already has {{document}}", { document: invoiceDisplayNumber(invoice) }) : isDraftInvoice(invoice) ? t("Draft saved") : t("Invoice created");

const InvoiceDraftDialog = ({
  open,
  onClose,
  title,
  sourceDetails = [],
  children,
  issueDate: startingIssueDate,
  paymentMethod: startingPaymentMethod,
  customerId,
  customerType,
  quickAdd,
  fields,
  onConfirm,
}: InvoiceDraftDialogProps) => {
  const { timeZone, countryAlpha2, documentLanguage } = useBusiness();
  const navigate = useNavigate();
  // Which of the two saves is running: its button shows it.
  const [submitting, setSubmitting] = useState<"draft" | "issue" | null>(null);
  const [created, setCreated] = useState<MadeInvoice | null>(null);
  const [language, setLanguage] = useState<Language>(documentLanguage);
  const [issueDate, setIssueDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState(startingPaymentMethod);
  // Every document path offers invoice or receipt, starting from the customer's type.
  const { data: customer } = useRpcQuery(api.customers.getCustomer, { id: customerId ?? "" }, { enabled: open && Boolean(customerId) });
  const startingKind = saleDocumentKind(customerId ? { customerType: customerType ?? customer?.customerType } : null);
  const [kind, setKind] = useState(startingKind);
  // Its own fill, so the customer's record landing moves only the kind.
  useFormFill(open, [startingKind], () => setKind(startingKind));

  useFormFill(open, [startingPaymentMethod], () => {
    setCreated(null);
    setSubmitting(null);
    setLanguage(documentLanguage);
    setDueDate("");
    setNotes("");
    setPaymentMethod(startingPaymentMethod);
  });
  // Its own fill, so a change of the source's date moves only the issue date.
  useFormFill(open, [startingIssueDate], () => setIssueDate(startingIssueDate || businessToday(timeZone)));

  const submit = async (draft: boolean) => {
    if (!issueDate) {
      toast({ title: t("Couldn't create invoice"), description: t("Issue date is required."), variant: "destructive" });
      return;
    }
    setSubmitting(draft ? "draft" : "issue");
    try {
      const invoice = await onConfirm({
        kind,
        draft,
        language,
        issueDate,
        dueDate: dueDate || undefined,
        notes: notes.trim() || undefined,
        paymentMethod,
      });
      if (!invoice) return;
      setCreated(invoice);
      toast({
        title: outcomeTitle(invoice),
        description: invoice.existed ? t("No new document was made.") : draft ? t("Issue it from Invoicing once it is ready.") : t("The invoice has been created successfully."),
        actions: [toastLinks.invoice(invoice.publicId)],
      });
    } catch (error) {
      toast(issueFailureToast(t("Couldn't create invoice"), error, countryAlpha2));
    } finally {
      setSubmitting(null);
    }
  };

  const viewInvoice = () => {
    if (!created) return;
    navigate(recordPath("invoicing", created.publicId));
    onClose();
  };

  return (
    <FormDialogShell
      open={open}
      onClose={onClose}
      showsMoney
      fields={fields}
      quickAdd={created ? undefined : quickAdd}
      title={created ? outcomeTitle(created) : title}
      description={created ? t("The invoice is ready for preview and download.") : undefined}
      size={created ? "4xl" : "3xl"}
      bodyClassName={created ? "gap-4" : undefined}
    >
      {created ? (
        <>
          <InvoicePreview invoice={created} onSaved={(saved) => setCreated({ ...saved, existed: created.existed })}>
            <Button type="submit" onClick={viewInvoice}>
              <EyeIcon />
              {t("View invoice")}
            </Button>
          </InvoicePreview>
        </>
      ) : (
        <div>
          {sourceDetails.length ? (
            <FieldSection title={t("Source")}>
              <dl className="grid gap-x-6 gap-y-2 text-control grid-cols-2">
                {sourceDetails.map((detail) => (
                  <div key={detail.label} className="flex min-w-0 items-baseline justify-between gap-3">
                    <dt className="shrink-0 text-muted-foreground">{detail.label}</dt>
                    <dd className="truncate font-medium">{detail.value}</dd>
                  </div>
                ))}
              </dl>
            </FieldSection>
          ) : null}

          {children}

          <FieldSection title={t("Document")}>
            <FieldRow>
              <Field>
                <FieldLabel>{t("Document")}</FieldLabel>
                <Select value={kind} onValueChange={(value) => setKind(value as DocumentIssueKind)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectOptions options={DOCUMENT_ISSUE_KIND.options()} />
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                {/* Not "Document language": beside the "Document" select, one name must not contain the other. */}
                <FieldLabel>{t("Invoice language")}</FieldLabel>
                <DocumentLanguageSelect value={language} onChange={setLanguage} />
              </Field>
              <DatePickerField label={t("Issue date")} value={issueDate} onChange={setIssueDate} required />
              <DatePickerField label={t("Due date")} value={dueDate} onChange={setDueDate} />
              {paymentMethod ? (
                <Field>
                  <FieldLabel>{t("Payment method")}</FieldLabel>
                  <Select value={paymentMethod} onValueChange={(value) => setPaymentMethod(value as PaymentMethod)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectOptions options={PAYMENT_METHOD.options()} />
                    </SelectContent>
                  </Select>
                </Field>
              ) : null}
            </FieldRow>
          </FieldSection>

          <NotesSection value={notes} onChange={setNotes} />

          <FormDialogFooter cancel="Cancel" busy={submitting !== null}>
            <Button
              type="button"
              variant="outline"
              loading={submitting === "draft"}
              disabled={submitting !== null}
              onClick={() => void submit(true)}
            >
              <FloppyDiskIcon />
              {t("Save draft")}
            </Button>
            <Button
              type="submit"
              onClick={(event) => {
                event.preventDefault();
                void submit(false);
              }}
              holdToConfirm
              holdLabel={t("Hold to issue")}
              loading={submitting === "issue"}
              disabled={submitting !== null}
            >
              <CheckIcon />
            </Button>
          </FormDialogFooter>
        </div>
      )}
    </FormDialogShell>
  );
};

export default InvoiceDraftDialog;
