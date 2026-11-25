import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatMoney } from "@/shared/currency";
import { t } from "@/lib/i18n";
import type { InvoiceRecord } from "@/lib/invoices-storage";
import {
  fetchSharedDocument,
  respondToSharedQuote,
  type SharedDocument,
  type SharedQuote,
} from "@/lib/share-storage";

// A shared document shows its amounts in its own currency.
const money = (v: number, currency: string | null | undefined) => formatMoney(v ?? 0, currency);

function QuoteView({ token, quote: initial }: { token: string; quote: SharedQuote }) {
  const [quote, setQuote] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const respond = async (action: "accept" | "decline") => {
    setBusy(true);
    setError(null);
    try {
      const result = await respondToSharedQuote(token, action);
      setQuote((q) => ({ ...q, status: result.status }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const open = quote.status === "sent";
  const statusLabel =
    quote.status === "accepted"
      ? t("You accepted this offer. Thank you!")
      : quote.status === "declined"
        ? t("You declined this offer.")
        : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {t("Offer")} {quote.id}
          </span>
          <Badge variant={quote.status === "accepted" ? "secondary" : "outline"}>
            {quote.status === "accepted"
              ? t("Accepted")
              : quote.status === "declined"
                ? t("Declined")
                : t("Awaiting your response")}
          </Badge>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {quote.customerName ? `${t("For")}: ${quote.customerName} · ` : ""}
          {quote.issueDate ? `${t("Issued")}: ${quote.issueDate}` : ""}
          {quote.validUntil ? ` · ${t("Valid until")}: ${quote.validUntil}` : ""}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Description")}</TableHead>
              <TableHead className="text-right">{t("Quantity")}</TableHead>
              <TableHead className="text-right">{t("Unit price")}</TableHead>
              <TableHead className="text-right">{t("Total")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {quote.items.map((item, index) => (
              <TableRow key={index}>
                <TableCell>{item.name ?? "—"}</TableCell>
                <TableCell className="text-right">{item.quantity}</TableCell>
                <TableCell className="text-right">
                  {money(item.unitPrice, quote.currency)}
                </TableCell>
                <TableCell className="text-right">
                  {money(item.lineTotal, quote.currency)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">{t("Subtotal")}</span>
            <span>{money(quote.subtotal, quote.currency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">{t("VAT")}</span>
            <span>{money(quote.vatAmount, quote.currency)}</span>
          </div>
          <div className="flex justify-between text-base font-semibold">
            <span>{t("Total")}</span>
            <span>{money(quote.total, quote.currency)}</span>
          </div>
        </div>
        {quote.notes ? <p className="text-sm text-muted-foreground">{quote.notes}</p> : null}
        {statusLabel ? (
          <p className="rounded-md border bg-muted/40 p-3 text-sm font-medium">{statusLabel}</p>
        ) : null}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        {open ? (
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => respond("accept")} disabled={busy}>
              {t("Accept offer")}
            </Button>
            <Button variant="outline" onClick={() => respond("decline")} disabled={busy}>
              {t("Decline")}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function InvoiceView({ doc }: { doc: Record<string, unknown> }) {
  const [downloading, setDownloading] = useState(false);
  const totals = (doc.totals ?? {}) as { grossAmount?: number };
  const labels = (doc.labels ?? {}) as { title?: string };
  const issuer = (doc.issuerSnapshot ?? {}) as { name?: string };

  const download = async () => {
    setDownloading(true);
    try {
      const [{ downloadInvoicePdf }, qrcode] = await Promise.all([
        import("@/components/invoicing/VercelLightInvoicePdf"),
        import("qrcode"),
      ]);
      const mydataQrUrl = typeof doc.mydataQrUrl === "string" ? doc.mydataQrUrl : null;
      const mydataDataUrl = mydataQrUrl
        ? await qrcode.toDataURL(mydataQrUrl, { margin: 1 })
        : undefined;
      // The share payload is the invoice snapshot the PDF renderer consumes.
      await downloadInvoicePdf(
        { ...doc, publicId: doc.id } as unknown as InvoiceRecord,
        { mydataDataUrl },
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {labels.title || t("Document")} {String(doc.documentNumber ?? doc.id)}
          </span>
          {doc.cancelled ? <Badge variant="destructive">{t("Cancelled")}</Badge> : null}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {issuer.name ? `${issuer.name} · ` : ""}
          {String(doc.issueDate ?? "")}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="korvin-dialog-surface p-4 text-center">
          <div className="text-sm text-muted-foreground">{t("Total")}</div>
          <div className="text-3xl font-semibold">
            {money(Number(totals.grossAmount ?? 0), doc.currency as string | undefined)}
          </div>
        </div>
        <Button onClick={download} disabled={downloading} className="w-full">
          {downloading ? t("Preparing PDF…") : t("Download PDF")}
        </Button>
      </CardContent>
    </Card>
  );
}

/** Public customer-facing page for a shared quote/invoice — no login; the
 *  tokenized URL is the capability. */
export default function SharePage() {
  const { token = "" } = useParams();
  const [doc, setDoc] = useState<SharedDocument | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchSharedDocument(token)
      .then((payload) => {
        if (!cancelled) setDoc(payload);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="min-h-screen bg-background px-4 py-10">
      <div className="mx-auto w-full max-w-2xl space-y-6">
        <p className="korvin-eyebrow text-center">LM Korvin</p>
        {error ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {error}
            </CardContent>
          </Card>
        ) : !doc ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {t("Loading…")}
            </CardContent>
          </Card>
        ) : doc.type === "quote" ? (
          <QuoteView token={token} quote={doc} />
        ) : (
          <InvoiceView doc={doc as unknown as Record<string, unknown>} />
        )}
      </div>
    </div>
  );
}
