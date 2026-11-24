import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Download, PaperPlaneRight, X } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import {
  emailAccountantExport,
  getAccountantExport,
  type AccountantExport,
} from "@/lib/accountant-storage";
import { downloadCsv } from "@/lib/csv-export";
import { t } from "@/lib/i18n";

/** First/last day of the PREVIOUS month — the range accountants usually want. */
function previousMonthRange(): { from: string; to: string } {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const last = new Date(now.getFullYear(), now.getMonth(), 0);
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { from: iso(first), to: iso(last) };
}

function downloadExport(data: AccountantExport, from: string, to: string) {
  const rates = [
    ...new Set(data.salesRows.flatMap((r) => Object.keys(r.vatBreakdown))),
  ].sort((a, b) => Number(b) - Number(a));
  downloadCsv(
    `sales-${from}_${to}.csv`,
    [
      t("Date"), t("Document"), t("Type"), "myDATA", "MARK", t("Customer"), "ΑΦΜ",
      ...rates.flatMap((r) => [`${t("Net")} ${r}%`, `${t("VAT")} ${r}%`]),
      t("Net total"), t("VAT total"), t("Gross total"), t("Currency"),
    ],
    data.salesRows.map((r) => [
      r.issueDate, r.documentNumber, r.kind, r.mydataDocType, r.mydataMark,
      r.customerName, r.customerTaxId,
      ...rates.flatMap((rate) => {
        const cell = r.vatBreakdown[rate];
        return [cell?.net ?? 0, cell?.vat ?? 0];
      }),
      r.netAmount, r.vatAmount, r.grossAmount, r.currency,
    ]),
  );
  downloadCsv(
    `expenses-${from}_${to}.csv`,
    [t("Date"), t("Reference"), t("Supplier"), "ΑΦΜ", t("Net"), t("VAT"), t("Shipping"), t("Discount"), t("Total"), t("Payment status"), t("Status")],
    data.expenseRows.map((r) => [
      r.orderDate, r.reference, r.supplierName, r.supplierTaxId,
      r.subtotal, r.taxAmount, r.shippingCost, r.discountAmount, r.totalAmount,
      r.paymentStatus, r.status,
    ]),
  );
  downloadCsv(
    `vat-summary-${from}_${to}.csv`,
    [t("Section"), t("Rate"), t("Net"), t("VAT")],
    [
      ...data.vatSummary.sales.map((s) => [t("Sales (output)"), `${s.rate}%`, s.net, s.vat]),
      [t("Sales total"), "", data.vatSummary.salesTotals.net, data.vatSummary.salesTotals.vat],
      [t("Purchases (input)"), "", data.vatSummary.purchases.net, data.vatSummary.purchases.vat],
      [
        t("VAT balance"), "",
        Math.round((data.vatSummary.salesTotals.net - data.vatSummary.purchases.net) * 100) / 100,
        Math.round((data.vatSummary.salesTotals.vat - data.vatSummary.purchases.vat) * 100) / 100,
      ],
    ],
  );
}

/** Period export for the org's accountant: sales journal, expenses journal
 *  and VAT summary as generic CSVs — download or email directly. */
export function AccountantExportDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const preset = previousMonthRange();
  const [from, setFrom] = useState(preset.from);
  const [to, setTo] = useState(preset.to);
  const [recipient, setRecipient] = useState("");
  const [busy, setBusy] = useState(false);

  const rangeValid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;

  const onDownload = async () => {
    setBusy(true);
    try {
      const data = await getAccountantExport(from, to);
      downloadExport(data, from, to);
      toast({
        title: t("Export ready"),
        description: `${data.salesRows.length} ${t("documents")}, ${data.expenseRows.length} ${t("orders")}`,
      });
    } catch (err) {
      toast({
        title: t("Couldn't build the export"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const onEmail = async () => {
    setBusy(true);
    try {
      const result = await emailAccountantExport(from, to, recipient.trim());
      if (result.status === "sent") {
        toast({ title: t("Email sent"), description: result.recipient });
      } else {
        toast({ title: t("Email not configured"), description: t("Outbound email is not configured on the server.") });
      }
    } catch (err) {
      toast({
        title: t("Couldn't send the export"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}>
      <FormDialogShell
        module="invoicing"
        title={t("Accountant export")}
        description={t("Sales journal, expenses journal and VAT summary as CSV — download or email them to your accountant.")}
        contentClassName="sm:max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="acc-from">
                {t("From")} <span className="korvin-dialog-required">*</span>
              </FieldLabel>
              <Input id="acc-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="acc-to">
                {t("To")} <span className="korvin-dialog-required">*</span>
              </FieldLabel>
              <Input id="acc-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="acc-recipient">{t("Accountant email (optional)")}</FieldLabel>
            <Input
              id="acc-recipient"
              type="email"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="logistis@example.com"
            />
          </Field>
        </div>
        <FormDialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            <X className="mr-1 h-4 w-4" />
            {t("Close")}
          </Button>
          <Button
            variant="outline"
            onClick={onEmail}
            disabled={busy || !rangeValid || !recipient.trim()}
          >
            <PaperPlaneRight className="mr-1 h-4 w-4" />
            {t("Email to accountant")}
          </Button>
          <Button onClick={onDownload} disabled={busy || !rangeValid}>
            <Download className="mr-1 h-4 w-4" />
            {t("Download CSVs")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
