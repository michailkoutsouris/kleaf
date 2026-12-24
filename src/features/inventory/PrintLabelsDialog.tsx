import { useId, useState } from "react";

import { DOCUMENT_ACTIONS, useDocumentActions } from "@/components/documents/DocumentActions";
import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldHint, FieldLabel, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { NumberInput } from "@/components/ui/input";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/state";
import { useBusiness } from "@/context/BusinessContext";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { joined } from "@/lib/printed-document";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { formatDocumentMoney } from "@/shared/document-format";
import type { InventoryItem } from "./inventory-storage";
import { itemTitle } from "./inventory-ui";
import { LABEL_COPIES_MAX, labelDocument } from "./label-document";

/** Prints an item's barcode label, one on each page of a label printer. Opened for an item with no `labelProblem`. */
export function PrintLabelsDialog({ open, onClose, item }: { open: boolean; onClose: () => void; item: InventoryItem | null }) {
  const uid = useId();
  const { currencyCode, documentLocale } = useBusiness();
  const [copies, setCopies] = useState("1");
  const [productId, setProductId] = useState("");
  useFormFill(open, [item], () => {
    setCopies("1");
    setProductId("");
  });
  const { busy, savePdf, print, sheet } = useDocumentActions();
  // It sells for its product's price (the one chosen of several), else for the item's own.
  const catalog = useRpcQuery(api.catalog.listCatalogItems, {}, { enabled: open });
  const products = (catalog.data ?? []).filter((one) => one.inventoryItemId === item?.id && one.isActive);
  const product = products.find((one) => one.id === productId) ?? products[0];
  const priceOf = (one: (typeof products)[number] | undefined) => {
    const price = one?.defaultPrice || item?.sellingPrice;
    return price ? formatDocumentMoney(price, currencyCode, documentLocale) : undefined;
  };

  const count = Number(copies);
  const refused = !Number.isInteger(count) || count < 1 || count > LABEL_COPIES_MAX;
  const label = item && catalog.data ? labelDocument(item, { price: priceOf(product), copies: refused ? 1 : count }) : null;
  const PdfIcon = DOCUMENT_ACTIONS.pdf.icon;
  const PrintIcon = DOCUMENT_ACTIONS.print.icon;

  return (
    <FormDialogShell open={open} onClose={onClose} showsMoney size="md" title={t("Print labels")} description={item ? itemTitle(item) : undefined}>
      <div className="space-y-4">
        <Field>
          <FieldLabel htmlFor={`${uid}-copies`}>{t("Number of labels")}</FieldLabel>
          <NumberInput
            id={`${uid}-copies`}
            min={1}
            max={LABEL_COPIES_MAX}
            step={1}
            value={copies}
            onChange={(event) => setCopies(event.target.value)}
            aria-invalid={refused ? true : undefined}
            aria-describedby={refused ? `${uid}-copies-error` : undefined}
          />
          {refused ? <FieldError id={`${uid}-copies-error`}>{t("Enter a whole number from 1 to {{max}}.", { max: formatNumber(LABEL_COPIES_MAX) })}</FieldError> : null}
        </Field>
        {products.length > 1 ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-price`}>{t("Price")}</FieldLabel>
            <Select value={product.id} onValueChange={setProductId}>
              <SelectTrigger id={`${uid}-price`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectOptions options={products.map((one) => ({ value: one.id, label: joined([one.customName || one.id, priceOf(one)], " · ") }))} />
              </SelectContent>
            </Select>
          </Field>
        ) : null}
        {/* One label, at its real size. */}
        {label ? (
          <div className="kleaf-frame mx-auto w-fit overflow-hidden">
            <DocumentSheet document={{ ...label, copies: 1 }} />
          </div>
        ) : catalog.isError ? (
          <ErrorState onRetry={() => void catalog.refetch()} />
        ) : (
          <LinesSkeleton count={2} />
        )}
        <FieldHint>{t("Made for a label printer with 50 × 30 mm labels: choose that paper size when you print.")}</FieldHint>
      </div>
      <FormDialogFooter cancel="Close">
        <Button type="button" variant="outline" onClick={() => label && void savePdf(label)} loading={busy !== null} disabled={!label || refused}>
          <PdfIcon />
          {t(DOCUMENT_ACTIONS.pdf.label)}
        </Button>
        <Button type="submit" onClick={() => label && void print(label)} disabled={!label || refused || busy !== null}>
          <PrintIcon />
          {t(DOCUMENT_ACTIONS.print.label)}
        </Button>
      </FormDialogFooter>
      {sheet}
    </FormDialogShell>
  );
}
