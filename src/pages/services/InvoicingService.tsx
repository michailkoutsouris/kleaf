import { useEffect, useMemo, useState } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { useSearchParams } from "react-router-dom";
import {
  Download,
  Copy,
  Euro,
  Eye,
  Globe,
  Invoice,
  Link2,
  Loader2,
  Mail,
  PaperPlaneRight,
  Receipt,
  Trash2,
  Truck,
  Undo2,
  Upload,
  X,
} from "@/components/ui/phosphor-icons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import InvoicePreview from "@/components/invoicing/InvoicePreview";
import { Badge } from "@/components/ui/badge";
import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { Dialog } from "@/components/ui/dialog";
import { MetricTile } from "@/components/ui/metric-tile";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionHeader } from "@/components/ui/section-header";
import { AccountantExportDialog } from "@/components/invoicing/AccountantExportDialog";
import { createShareLink, shareUrl } from "@/lib/share-storage";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useAuth } from "@/context/AuthContext";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useOrgRole } from "@/hooks/useOrgRole";
import { useToast } from "@/hooks/use-toast";
import { formatInvoiceDate, formatInvoiceMoney } from "@/lib/invoice-format";
import { t } from "@/lib/i18n";
import type {
  InvoiceDocumentKind,
  InvoiceLabels,
  InvoiceLanguage,
  InvoiceRecord,
  InvoiceSourceType,
} from "@/lib/invoices-storage";
import {
  createCreditNote,
  deleteInvoice,
  emailInvoice,
  submitInvoiceToMydata,
  updateDeliveryStatus,
  updateInvoiceLanguage,
  type DeliveryStatus,
  type MydataSettings,
} from "@/lib/invoices-storage";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldLabel } from "@/components/ui/field";

const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  issued: "Issued",
  in_transit: "In transit",
  delivered: "Delivered",
};

const NEXT_DELIVERY_STATUS: Record<DeliveryStatus, DeliveryStatus | null> = {
  issued: "in_transit",
  in_transit: "delivered",
  delivered: null,
};
import { api } from "@/lib/rpc-api";
import { buildDocumentQrs, type PaymentSettings } from "@/lib/payment-qr";

const SOURCE_LABELS: Record<InvoiceSourceType, string> = {
  customer_sale: "Customer sale",
  vehicle_repair_order: "Repair order",
  vehicle_sale_listing: "Vehicle sale",
  vehicle_rental: "Vehicle rental",
  invoice_credit: "Credit note",
  customer_sale_delivery: "Delivery note",
};

const DOCUMENT_KIND_LABELS: Record<InvoiceDocumentKind, string> = {
  sales_invoice: "Sales invoice",
  retail_receipt: "Retail receipt",
  service_invoice: "Service invoice",
  vehicle_sales_invoice: "Vehicle sales invoice",
  rental_invoice: "Rental invoice",
  apy: "Service receipt",
  credit_note: "Credit note",
  delivery_note: "Delivery note",
};

const INVOICE_LABELS: Record<
  InvoiceLanguage,
  Record<InvoiceDocumentKind, InvoiceLabels>
> = {
  en: {
    sales_invoice: buildInvoiceLabels("en", "Sales Invoice"),
    retail_receipt: buildInvoiceLabels("en", "Retail Receipt"),
    service_invoice: buildInvoiceLabels("en", "Service Invoice"),
    vehicle_sales_invoice: buildInvoiceLabels("en", "Vehicle Sales Invoice"),
    rental_invoice: buildInvoiceLabels("en", "Rental Invoice"),
    apy: buildInvoiceLabels("en", "Service Receipt"),
    credit_note: buildInvoiceLabels("en", "Credit Note"),
    delivery_note: buildInvoiceLabels("en", "Delivery Note"),
  },
  el: {
    sales_invoice: buildInvoiceLabels("el", "Τιμολόγιο Πώλησης"),
    retail_receipt: buildInvoiceLabels("el", "Απόδειξη Λιανικής"),
    service_invoice: buildInvoiceLabels("el", "Τιμολόγιο Παροχής Υπηρεσιών"),
    vehicle_sales_invoice: buildInvoiceLabels(
      "el",
      "Τιμολόγιο Πώλησης Οχήματος",
    ),
    rental_invoice: buildInvoiceLabels("el", "Τιμολόγιο Μίσθωσης"),
    apy: buildInvoiceLabels("el", "Απόδειξη Παροχής Υπηρεσιών"),
    credit_note: buildInvoiceLabels("el", "Πιστωτικό Τιμολόγιο"),
    delivery_note: buildInvoiceLabels("el", "Δελτίο Αποστολής"),
  },
};

const SOURCE_METADATA_LABELS: Record<
  string,
  Record<InvoiceLanguage, string>
> = {
  "Sale ID": { en: "Sale ID", el: "Αρ. πώλησης" },
  "Αρ. πώλησης": { en: "Sale ID", el: "Αρ. πώλησης" },
  "Repair order ID": { en: "Repair order ID", el: "Αρ. εντολής" },
  "Αρ. εντολής": { en: "Repair order ID", el: "Αρ. εντολής" },
  "Listing ID": { en: "Listing ID", el: "Αρ. καταχώρισης" },
  "Αρ. καταχώρισης": { en: "Listing ID", el: "Αρ. καταχώρισης" },
  "Rental ID": { en: "Rental ID", el: "Αρ. μίσθωσης" },
  "Αρ. μίσθωσης": { en: "Rental ID", el: "Αρ. μίσθωσης" },
  Vehicle: { en: "Vehicle", el: "Όχημα" },
  Όχημα: { en: "Vehicle", el: "Όχημα" },
  Plate: { en: "Plate", el: "Πινακίδα" },
  Πινακίδα: { en: "Plate", el: "Πινακίδα" },
  "Rental period": { en: "Rental period", el: "Περίοδος μίσθωσης" },
  "Περίοδος μίσθωσης": { en: "Rental period", el: "Περίοδος μίσθωσης" },
  "Pickup mileage": { en: "Pickup mileage", el: "Χλμ. παραλαβής" },
  "Χλμ. παραλαβής": { en: "Pickup mileage", el: "Χλμ. παραλαβής" },
  "Return mileage": { en: "Return mileage", el: "Χλμ. επιστροφής" },
  "Χλμ. επιστροφής": { en: "Return mileage", el: "Χλμ. επιστροφής" },
  VIN: { en: "VIN", el: "VIN" },
};

function buildInvoiceLabels(
  language: InvoiceLanguage,
  title: string,
): InvoiceLabels {
  const shared =
    language === "en"
      ? {
          invoiceNumber: "Document No.",
          issueDate: "Issue date",
          dueDate: "Due date",
          issuer: "Issuer",
          customer: "Customer",
          contactName: "Contact",
          taxId: "VAT / Tax ID",
          taxOffice: "Tax office",
          gemi: "GEMI",
          profession: "Profession",
          address: "Address",
          description: "Description",
          quantity: "Qty",
          unit: "Unit",
          unitPrice: "Unit price",
          discount: "Discount",
          vatRate: "VAT",
          net: "Net",
          vat: "VAT amount",
          gross: "Total",
          subtotal: "Net subtotal",
          totalVat: "VAT total",
          grandTotal: "Amount due",
          paymentMethod: "Payment method",
          notes: "Notes",
          sourceMetadata: "Source details",
          currency: "Currency",
          paymentMethods: {
            cash: "Cash",
            card: "Card",
            transfer: "Bank transfer",
            other: "Other",
          },
        }
      : {
          invoiceNumber: "Αρ. παραστατικού",
          issueDate: "Ημερομηνία έκδοσης",
          dueDate: "Ημερομηνία λήξης",
          issuer: "Εκδότης",
          customer: "Πελάτης",
          contactName: "Επαφή",
          taxId: "ΑΦΜ",
          taxOffice: "ΔΟΥ",
          gemi: "ΓΕΜΗ",
          profession: "Επάγγελμα",
          address: "Διεύθυνση",
          description: "Περιγραφή",
          quantity: "Ποσ.",
          unit: "Μον.",
          unitPrice: "Τιμή μον.",
          discount: "Έκπτωση",
          vatRate: "ΦΠΑ",
          net: "Καθαρή αξία",
          vat: "Ποσό ΦΠΑ",
          gross: "Σύνολο",
          subtotal: "Καθαρή αξία",
          totalVat: "Σύνολο ΦΠΑ",
          grandTotal: "Πληρωτέο",
          paymentMethod: "Τρόπος πληρωμής",
          notes: "Σημειώσεις",
          sourceMetadata: "Στοιχεία πηγής",
          currency: "Νόμισμα",
          paymentMethods: {
            cash: "Μετρητά",
            card: "Κάρτα",
            transfer: "Τραπεζική μεταφορά",
            other: "Άλλο",
          },
        };

  return { ...shared, title };
}

// Retail credit notes (myDATA 11.4) carry a distinct legal title; the server
// stamps it on the stored labels, so re-derive it when switching languages.
const RETAIL_CREDIT_TITLES: Record<InvoiceLanguage, string> = {
  en: "Retail Credit Note",
  el: "Πιστωτικό Λιανικής",
};

function translateInvoice(
  invoice: InvoiceRecord,
  language: InvoiceLanguage,
): InvoiceRecord {
  const labels = INVOICE_LABELS[language][invoice.documentKind];
  const isRetailCredit =
    invoice.documentKind === "credit_note" && invoice.mydataDocType === "11.4";
  return {
    ...invoice,
    language,
    labels: isRetailCredit
      ? { ...labels, title: RETAIL_CREDIT_TITLES[language] }
      : labels,
    sourceMetadata: invoice.sourceMetadata?.map((item) => ({
      ...item,
      label: SOURCE_METADATA_LABELS[item.label]?.[language] ?? item.label,
    })),
  };
}

const InvoicingService = () => {
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [languageOverrides, setLanguageOverrides] = useState<
    Record<string, InvoiceLanguage>
  >({});
  const [languageUpdatingId, setLanguageUpdatingId] = useState<string | null>(
    null,
  );
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [accountantOpen, setAccountantOpen] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(
    null,
  );
  const [pendingDelete, setPendingDelete] = useState<InvoiceRecord | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [pendingCredit, setPendingCredit] = useState<InvoiceRecord | null>(
    null,
  );
  const [crediting, setCrediting] = useState(false);
  const [pendingSubmit, setPendingSubmit] = useState<InvoiceRecord | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [emailTarget, setEmailTarget] = useState<InvoiceRecord | null>(null);
  const [emailTo, setEmailTo] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [emailing, setEmailing] = useState(false);

  useEffect(() => {
    document.title = `LM Korvin - ${t("Invoicing")}`;
  }, []);

  const { data: invoicesData, isPending: isInitialLoading } = useRpcQuery<
    InvoiceRecord[]
  >(api.invoices.listInvoices, {}, { enabled: hasOrganization });

  // myDATA availability: the submit action only lights up when the worker flag
  // is on AND the org has saved its AADE credentials.
  const { data: mydataSettings } = useRpcQuery<MydataSettings>(
    api.mydata.getSettings,
    {},
    { enabled: hasOrganization },
  );
  const mydataReady = Boolean(
    mydataSettings?.enabled && mydataSettings?.configured,
  );

  // Org payment identifiers (IRIS/SEPA QR + RF reference on documents).
  const { data: orgSettings } = useRpcQuery<{
    payment?: PaymentSettings | null;
  }>(api.settings.getSettings, {}, { enabled: hasOrganization });
  const paymentSettings = orgSettings?.payment ?? null;

  // Documents that already have an active credit note (one πιστωτικό per doc).
  const creditedPublicIds = useMemo(
    () =>
      new Set(
        (invoicesData ?? [])
          .filter((row) => row.documentKind === "credit_note")
          .map((row) => row.relatedInvoicePublicId)
          .filter(Boolean),
      ),
    [invoicesData],
  );

  const invoices = useMemo(
    () =>
      [...((invoicesData ?? []) as InvoiceRecord[])].sort((left, right) => {
        const dateCompare = (right.issueDate ?? "").localeCompare(
          left.issueDate ?? "",
        );
        if (dateCompare !== 0) return dateCompare;
        return Number(right.createdAt ?? 0) - Number(left.createdAt ?? 0);
      }),
    [invoicesData],
  );
  const selectedPublicId = searchParams.get("invoice");
  const hasResolved = invoicesData !== undefined;

  const getDisplayInvoice = (invoice: InvoiceRecord) =>
    translateInvoice(
      invoice,
      languageOverrides[invoice.publicId] ?? invoice.language,
    );

  const metrics = useMemo(() => {
    const totalAmount = invoices.reduce(
      (sum, invoice) => sum + Number(invoice.totals.payableAmount ?? 0),
      0,
    );
    const activeSources = new Set(
      invoices.map(
        (invoice) => `${invoice.sourceType}:${invoice.sourcePublicId}`,
      ),
    ).size;
    const greekCount = invoices.filter(
      (invoice) =>
        (languageOverrides[invoice.publicId] ?? invoice.language) === "el",
    ).length;
    return {
      totalAmount,
      activeSources,
      greekCount,
    };
  }, [invoices, languageOverrides]);

  const handlePreview = (invoice: InvoiceRecord) => {
    const displayInvoice = getDisplayInvoice(invoice);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("invoice", invoice.publicId);
    setSearchParams(nextParams, { replace: true });
    setPreviewInvoice(displayInvoice);
  };

  const copyShareLink = async (invoiceId: string) => {
    try {
      const link = await createShareLink("invoice", invoiceId);
      await navigator.clipboard.writeText(shareUrl(link));
      toast({ title: t("Share link copied"), description: t("The customer can view and download the PDF.") });
    } catch (err) {
      toast({
        title: t("Couldn't create the share link"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  const handleDownload = async (invoice: InvoiceRecord) => {
    const displayInvoice = getDisplayInvoice(invoice);
    setDownloadingId(invoice.publicId);
    try {
      const [{ downloadInvoicePdf }, { toDataURL }] = await Promise.all([
        import("@/components/invoicing/VercelLightInvoicePdf"),
        import("qrcode"),
      ]);
      const qrs = buildDocumentQrs(displayInvoice, paymentSettings);
      const [paymentDataUrl, mydataDataUrl] = await Promise.all([
        qrs.payment ? toDataURL(qrs.payment.payload, { margin: 1 }) : undefined,
        qrs.mydataUrl ? toDataURL(qrs.mydataUrl, { margin: 1 }) : undefined,
      ]);
      await downloadInvoicePdf(displayInvoice, {
        paymentDataUrl,
        paymentRf: qrs.payment?.rf,
        mydataDataUrl,
      });
    } catch (error) {
      toast({
        title: t("Couldn't download invoice"),
        description:
          error instanceof Error
            ? error.message
            : t("Failed to download invoice."),
        variant: "destructive",
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleLanguageChange = async (
    invoice: InvoiceRecord,
    language: InvoiceLanguage,
  ) => {
    if (
      (languageOverrides[invoice.publicId] ?? invoice.language) === language
    ) {
      return;
    }
    const previousLanguage =
      languageOverrides[invoice.publicId] ?? invoice.language;
    setLanguageOverrides((current) => ({
      ...current,
      [invoice.publicId]: language,
    }));
    setPreviewInvoice((current) =>
      current?.publicId === invoice.publicId
        ? translateInvoice(invoice, language)
        : current,
    );
    setLanguageUpdatingId(invoice.publicId);
    try {
      await updateInvoiceLanguage(invoice.publicId, language);
      toast({
        title: t("Invoice language updated"),
        description: t("The invoice language has been updated."),
      });
    } catch (error) {
      setLanguageOverrides((current) => ({
        ...current,
        [invoice.publicId]: previousLanguage,
      }));
      setPreviewInvoice((current) =>
        current?.publicId === invoice.publicId
          ? translateInvoice(invoice, previousLanguage)
          : current,
      );
      toast({
        title: t("Couldn't update invoice language"),
        description:
          error instanceof Error
            ? error.message
            : t("Failed to update invoice language."),
        variant: "destructive",
      });
    } finally {
      setLanguageUpdatingId(null);
    }
  };

  const openEmailDialog = (invoice: InvoiceRecord) => {
    setEmailTarget(invoice);
    setEmailTo(invoice.customerSnapshot?.email ?? "");
    setEmailMessage("");
  };

  const handleEmailSend = async () => {
    if (!emailTarget) return;
    setEmailing(true);
    try {
      const displayInvoice = getDisplayInvoice(emailTarget);
      const [{ renderInvoicePdfBase64 }, { toDataURL }] = await Promise.all([
        import("@/components/invoicing/VercelLightInvoicePdf"),
        import("qrcode"),
      ]);
      const qrs = buildDocumentQrs(displayInvoice, paymentSettings);
      const [paymentDataUrl, mydataDataUrl] = await Promise.all([
        qrs.payment ? toDataURL(qrs.payment.payload, { margin: 1 }) : undefined,
        qrs.mydataUrl ? toDataURL(qrs.mydataUrl, { margin: 1 }) : undefined,
      ]);
      const pdfBase64 = await renderInvoicePdfBase64(displayInvoice, {
        paymentDataUrl,
        paymentRf: qrs.payment?.rf,
        mydataDataUrl,
      });
      const result = await emailInvoice(emailTarget.publicId, pdfBase64, {
        to: emailTo.trim() || undefined,
        message: emailMessage.trim() || undefined,
      });
      if (result.skipped) {
        toast({
          title: t("Email is not configured"),
          description: t(
            "Add a RESEND_API_KEY secret to enable sending. The document was not emailed.",
          ),
          variant: "destructive",
        });
      } else {
        toast({
          title: t("Document emailed"),
          description: result.to,
        });
        setEmailTarget(null);
      }
    } catch (error) {
      toast({
        title: t("Couldn't email the document"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setEmailing(false);
    }
  };

  const handleMydataSubmit = async () => {
    if (!pendingSubmit) return;
    setSubmitting(true);
    try {
      const result = await submitInvoiceToMydata(pendingSubmit.publicId);
      toast({
        title: t("Transmitted to myDATA"),
        description: `MARK ${result.mark ?? ""}`.trim(),
      });
      setPendingSubmit(null);
    } catch (error) {
      toast({
        title: t("myDATA transmission failed"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdvanceDelivery = async (invoice: InvoiceRecord) => {
    const current = (invoice.deliveryDetails?.status ?? "issued") as DeliveryStatus;
    const next = NEXT_DELIVERY_STATUS[current];
    if (!next) return;
    try {
      await updateDeliveryStatus(invoice.publicId, next);
      toast({
        title: t("Delivery status updated"),
        description: t(DELIVERY_STATUS_LABELS[next]),
      });
    } catch (error) {
      toast({
        title: t("Couldn't update the delivery status"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    }
  };

  const handleCreditNote = async () => {
    if (!pendingCredit) return;
    setCrediting(true);
    try {
      const credit = await createCreditNote(pendingCredit.publicId);
      toast({
        title: t("Credit note issued"),
        description: credit.documentNumber ?? credit.publicId,
      });
      setPendingCredit(null);
    } catch (error) {
      toast({
        title: t("Couldn't issue the credit note"),
        description:
          error instanceof Error
            ? error.message
            : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setCrediting(false);
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteInvoice(pendingDelete.publicId);
      toast({
        title: t("Invoice removed"),
        description: t("The invoice has been removed."),
      });
      if (selectedPublicId === pendingDelete.publicId) {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete("invoice");
        setSearchParams(nextParams, { replace: true });
      }
      setPendingDelete(null);
    } catch (error) {
      toast({
        title: t("Couldn't remove invoice"),
        description:
          error instanceof Error
            ? error.message
            : t("Failed to remove invoice."),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const invoiceColumns = useMemo<ColumnDef<InvoiceRecord>[]>(
    () => [
      {
        id: "invoice",
        accessorKey: "publicId",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Invoice")} />
        ),
        cell: ({ row }) => {
          const invoice = row.original;
          const displayInvoice = getDisplayInvoice(invoice);
          return (
            <DataTableTextStack>
              <span className="flex items-center gap-2">
                <DataTableCodeText>
                  {invoice.publicId}
                </DataTableCodeText>
                {invoice.cancelledAt ? (
                  <Badge variant="destructive">{t("Cancelled")}</Badge>
                ) : null}
                {invoice.mydataStatus === "submitted" ? (
                  <Badge variant="secondary" title={invoice.mydataMark ?? undefined}>
                    myDATA ✓
                  </Badge>
                ) : invoice.mydataStatus === "cancelled" ? (
                  <Badge variant="outline">myDATA — {t("Cancelled")}</Badge>
                ) : invoice.mydataStatus === "failed" ? (
                  <Badge variant="destructive" title={invoice.mydataError ?? undefined}>
                    myDATA ✗
                  </Badge>
                ) : null}
                {invoice.documentKind === "delivery_note" ? (
                  <Badge variant="outline">
                    {t(
                      DELIVERY_STATUS_LABELS[
                        (invoice.deliveryDetails?.status ?? "issued") as DeliveryStatus
                      ],
                    )}
                  </Badge>
                ) : null}
              </span>
              <DataTableSecondaryText>{displayInvoice.labels.title}</DataTableSecondaryText>
            </DataTableTextStack>
          );
        },
        // The old SearchField's multi-field haystack, verbatim.
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const invoice = row.original;
          const haystack = [
            invoice.publicId,
            invoice.documentNumber ?? "",
            invoice.sourcePublicId,
            invoice.sourceSalePublicId,
            getDisplayInvoice(invoice).labels.title,
            invoice.customerSnapshot.name,
            invoice.issuerSnapshot.name,
            SOURCE_LABELS[invoice.sourceType],
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return haystack.includes(term);
        },
        enableHiding: false,
        meta: {
          label: t("Invoice"),
          variant: "text",
          placeholder: t("Search invoices"),
        },
      },
      {
        // Filter-only column (source type) — hidden via
        // initialState.columnVisibility, surfaced through the toolbar.
        // The visible "source" column sorts on a composite value, so the
        // exact-match facet needs its own bare sourceType accessor.
        id: "sourceType",
        accessorFn: (invoice) => invoice.sourceType,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Source"),
          variant: "multiSelect",
          options: Object.entries(SOURCE_LABELS).map(([value, label]) => ({
            value,
            label: t(label),
          })),
        },
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "source",
        accessorFn: (invoice) => `${invoice.sourceType} ${invoice.sourcePublicId}`,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Source")} />
        ),
        cell: ({ row }) => (
          <DataTableTextStack>
            <DataTablePrimaryText>{t(SOURCE_LABELS[row.original.sourceType])}</DataTablePrimaryText>
            <DataTableCodeText>{row.original.sourcePublicId}</DataTableCodeText>
          </DataTableTextStack>
        ),
        meta: { label: t("Source") },
      },
      {
        id: "customer",
        accessorFn: (invoice) => invoice.customerSnapshot.name || "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Customer")} />
        ),
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.customerSnapshot.name || "—"}</DataTablePrimaryText>
        ),
        meta: { label: t("Customer") },
      },
      {
        id: "issueDate",
        accessorKey: "issueDate",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Issue date")} />
        ),
        cell: ({ row }) => (
          <DataTableDateText>
            {formatInvoiceDate(row.original.issueDate, getDisplayInvoice(row.original).language)}
          </DataTableDateText>
        ),
        meta: { label: t("Issue date") },
      },
      {
        id: "language",
        accessorFn: (invoice) => getDisplayInvoice(invoice).language,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Language")} />
        ),
        cell: ({ row }) => {
          const invoice = row.original;
          const language = getDisplayInvoice(invoice).language;
          return (
            <Select
              value={language}
              onValueChange={(value) => void handleLanguageChange(invoice, value as InvoiceLanguage)}
              disabled={!canEdit || languageUpdatingId === invoice.publicId}
            >
              <SelectTrigger className="h-8 w-[118px]" aria-label={t("Invoice language")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="el">{t("Greek")}</SelectItem>
                <SelectItem value="en">{t("English")}</SelectItem>
              </SelectContent>
            </Select>
          );
        },
        // Matches on the DISPLAYED language (override-aware), as before.
        filterFn: arrIncludesExact,
        meta: {
          label: t("Language"),
          variant: "multiSelect",
          options: [
            { value: "el", label: t("Greek") },
            { value: "en", label: t("English") },
          ],
        },
      },
      {
        // Filter-only column (document kind) — hidden via
        // initialState.columnVisibility, surfaced through the toolbar.
        id: "documentKind",
        accessorFn: (invoice) => invoice.documentKind,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Document kind"),
          variant: "multiSelect",
          options: Object.entries(DOCUMENT_KIND_LABELS).map(
            ([value, label]) => ({ value, label: t(label) }),
          ),
        },
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "amount",
        accessorFn: (invoice) => invoice.totals.payableAmount,
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Amount")} />
          </div>
        ),
        cell: ({ row }) => {
          const invoice = row.original;
          return (
            <div className="text-right">
              <DataTableAmountText>
                {formatInvoiceMoney(
                  invoice.totals.payableAmount,
                  invoice.totals.currency,
                  getDisplayInvoice(invoice).language,
                )}
              </DataTableAmountText>
            </div>
          );
        },
        meta: { label: t("Amount") },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const invoice = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <DataTableIconActionButton aria-label={t("Preview invoice")} onClick={() => handlePreview(invoice)}>
                <Eye className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton aria-label={t("Copy share link")} title={t("Copy share link")} onClick={() => void copyShareLink(invoice.publicId)}>
                <Copy className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton aria-label={t("Download invoice")} onClick={() => void handleDownload(invoice)} disabled={downloadingId === invoice.publicId}>
                <Download className="h-4 w-4" />
              </DataTableIconActionButton>
              {invoice.documentKind === "delivery_note" ? (
                <DataTableIconActionButton
                  aria-label={t("Advance delivery status")}
                  title={t("Advance delivery status")}
                  onClick={() => void handleAdvanceDelivery(invoice)}
                  disabled={!canEdit || invoice.cancelledAt != null || invoice.deliveryDetails?.status === "delivered"}
                >
                  <Truck className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton
                aria-label={t("Transmit to myDATA")}
                title={mydataReady ? t("Transmit to myDATA") : t("Configure myDATA credentials in Organization Settings first")}
                onClick={() => setPendingSubmit(invoice)}
                disabled={!canEdit || !mydataReady || invoice.cancelledAt != null || invoice.mydataStatus === "submitted" || invoice.mydataStatus === "cancelled"}
              >
                <PaperPlaneRight className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton aria-label={t("Email document")} title={t("Email document")} onClick={() => openEmailDialog(invoice)} disabled={!canEdit}>
                <Mail className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Issue credit note")}
                title={t("Issue credit note")}
                onClick={() => setPendingCredit(invoice)}
                disabled={!canEdit || invoice.documentKind === "credit_note" || invoice.documentKind === "delivery_note" || creditedPublicIds.has(invoice.publicId) || invoice.cancelledAt != null}
              >
                <Undo2 className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton aria-label={t("Remove invoice")} tone="danger" onClick={() => setPendingDelete(invoice)} disabled={!canEdit}>
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 352,
      },
    ],
    [canEdit, creditedPublicIds, downloadingId, languageOverrides, languageUpdatingId, mydataReady],
  );

  const invoiceTable = useReactTable({
    data: invoices,
    columns: invoiceColumns,
    getRowId: (row) => row.publicId,
    initialState: {
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      columnVisibility: { sourceType: false, documentKind: false },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.invoicing}
        kicker={t("Generated invoice documents")}
        title={t("Invoicing")}
        description={t(
          "Preview, download and remove generated invoice snapshots.",
        )}
        showInitialSkeleton={isInitialLoading}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
          />
        }
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t(
              "Create your organization first to generate invoices.",
            )}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Generated invoices")}
              value={
                <span className="font-mono tabular-nums">
                  {invoices.length.toLocaleString()}
                </span>
              }
              icon={Invoice}
            />
            <MetricTile
              title={t("Total invoiced")}
              value={
                <span className="font-mono tabular-nums">
                  {formatInvoiceMoney(metrics.totalAmount, "EUR")}
                </span>
              }
              icon={Euro}
            />
            <MetricTile
              title={t("Invoiced sources")}
              value={
                <span className="font-mono tabular-nums">
                  {metrics.activeSources.toLocaleString()}
                </span>
              }
              icon={Link2}
            />
            <MetricTile
              title={t("Greek invoices")}
              value={
                <span className="font-mono tabular-nums">
                  {metrics.greekCount.toLocaleString()}
                </span>
              }
              icon={Globe}
            />
          </div>
        }
      >
        <section className="space-y-4 section-change">
          <SectionHeader
            title={t("Issued documents")}
            actions={
              <Button variant="outline" onClick={() => setAccountantOpen(true)}>
                {t("Accountant export")}
              </Button>
            }
          />

          {isInitialLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              {t("Loading invoices...")}
            </div>
          ) : hasResolved && invoices.length === 0 ? (
            <DataTableZeroState
              icon={
                <StaticModuleIcon
                  module="invoicing"
                  className="h-12 w-12 opacity-50"
                />
              }
              title={t("No invoices yet")}
              description={t(
                "Send a sale, repair order, vehicle sale or rental for invoicing to generate the first invoice.",
              )}
            />
          ) : (
            <DataTable table={invoiceTable} summaryLabel={t("invoices")}>
              <DataTableToolbar table={invoiceTable} />
            </DataTable>
          )}
        </section>
      </ServicePageShell>
      <AccountantExportDialog open={accountantOpen} onClose={() => setAccountantOpen(false)} />

      <Dialog
        open={Boolean(previewInvoice)}
        onOpenChange={(open) => {
          if (!open) setPreviewInvoice(null);
        }}
      >
        {previewInvoice ? (
          <FormDialogShell
            title={t("Invoice preview")}
            description={previewInvoice.publicId}
            contentClassName="max-w-[calc(100vw-1rem)] sm:max-w-[900px]"
            bodyClassName="gap-4"
            scrollBody={true}
          >
            <InvoicePreview
              paymentSettings={paymentSettings}
              invoice={previewInvoice}
              scale="compact"
              className="shrink-0"
            />
            <FormDialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setPreviewInvoice(null)}
              >
                <X className="h-4 w-4" />
                {t("Cancel")}
              </Button>
              <Button
                type="button"
                onClick={() => handleDownload(previewInvoice)}
                disabled={downloadingId === previewInvoice.publicId}
              >
                <Download className="h-4 w-4" />
                {t("Download invoice")}
              </Button>
            </FormDialogFooter>
          </FormDialogShell>
        ) : null}
      </Dialog>

      <DeleteConfirmDialog
        open={Boolean(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
        title={t("Remove invoice")}
        description={t(
          "This removes the generated invoice snapshot. The source transaction stays unchanged.",
        )}
        itemName={pendingDelete?.publicId}
        onConfirm={handleDelete}
        isLoading={deleting}
      />

      <Dialog
        open={Boolean(emailTarget)}
        onOpenChange={(next) => {
          if (!next) setEmailTarget(null);
        }}
      >
        {emailTarget ? (
          <FormDialogShell
            module="invoicing"
            title={t("Email document")}
            description={
              emailTarget.documentNumber ?? emailTarget.publicId
            }
            contentClassName="sm:max-w-xl"
          >
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void handleEmailSend();
              }}
            >
              <Field>
                <FieldLabel htmlFor="email-to">
                  {t("Recipient")}{" "}
                  <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="email-to"
                  type="email"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder="customer@example.com"
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="email-message">
                  {t("Message")}
                </FieldLabel>
                <Textarea
                  id="email-message"
                  value={emailMessage}
                  onChange={(e) => setEmailMessage(e.target.value)}
                  placeholder={t("Optional — a default message is used if empty")}
                  rows={3}
                  maxLength={5000}
                />
              </Field>
              <FormDialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEmailTarget(null)}
                  disabled={emailing}
                >
                  <X />
                  {t("Cancel")}
                </Button>
                <Button type="submit" disabled={emailing || !emailTo.trim()}>
                  {emailing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <PaperPlaneRight />
                  )}
                  {emailing ? t("Sending…") : t("Send document")}
                </Button>
              </FormDialogFooter>
            </form>
          </FormDialogShell>
        ) : null}
      </Dialog>

      <AlertDialog
        open={Boolean(pendingSubmit)}
        onOpenChange={(next) => {
          if (!next) setPendingSubmit(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Transmit to myDATA?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "The document will be registered with ΑΑΔΕ and receive a MARK. A registered document cannot be deleted — only cancelled at myDATA.",
              )}
              {pendingSubmit ? (
                <span className="mt-2 block font-medium text-foreground">
                  {pendingSubmit.documentNumber ?? pendingSubmit.publicId}
                  {mydataSettings?.environment === "sandbox"
                    ? ` · ${t("sandbox environment")}`
                    : ""}
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>
              <X className="h-4 w-4" />
              {t("Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={(event) => {
                event.preventDefault();
                void handleMydataSubmit();
              }}
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              {submitting ? t("Transmitting…") : t("Transmit to myDATA")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(pendingCredit)}
        onOpenChange={(next) => {
          if (!next) setPendingCredit(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Issue credit note?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "A numbered credit note will be issued that fully credits this document. This is a legal document — it can be cancelled afterwards but not edited.",
              )}
              {pendingCredit ? (
                <span className="mt-2 block font-medium text-foreground">
                  {pendingCredit.documentNumber ?? pendingCredit.publicId}
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={crediting}>
              <X className="h-4 w-4" />
              {t("Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={crediting}
              onClick={(event) => {
                event.preventDefault();
                void handleCreditNote();
              }}
            >
              {crediting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Receipt className="h-4 w-4" />
              )}
              {crediting ? t("Issuing…") : t("Issue credit note")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default InvoicingService;
