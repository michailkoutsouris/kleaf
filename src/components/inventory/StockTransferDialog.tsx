import { useEffect, useState } from "react";

import { LocationSelect } from "@/components/locations/LocationSelect";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { StockFigures } from "@/components/inventory/StockFigures";
import { ArrowsLeftRightIcon, XIcon } from "@/components/ui/phosphor-icons";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { transferStock, type InventoryItem } from "@/lib/storage";
import { formatUnitLabel } from "@/lib/unit-options";

interface StockTransferDialogProps {
  open: boolean;
  onClose: () => void;
  item: InventoryItem | null;
  onUpdate: () => void;
}

/**
 * Moves stock from an item to the same SKU at another location. The
 * destination row is created on the fly the first time an item is transferred
 * to a location. Source location is fixed (the item's own location).
 */
const StockTransferDialog = ({
  open,
  onClose,
  item,
  onUpdate,
}: StockTransferDialogProps) => {
  const { toast } = useToast();
  const [toLocationId, setToLocationId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  // The step is checked when Transfer is pressed: what it still needs is then said under the field.
  const [checked, setChecked] = useState(false);
  // Unit tracking (strict): serial/lot detail for tracked items.
  const [serialsText, setSerialsText] = useState("");
  const [lotsText, setLotsText] = useState("");

  useEffect(() => {
    if (!open) return;
    setChecked(false);
    setToLocationId("");
    setQuantity("1");
    setNotes("");
    setSerialsText("");
    setLotsText("");
  }, [open, item]);

  if (!item) return null;

  const available = Number(item.currentStock ?? 0);
  const qty = Number(quantity);
  const invalidQty = !Number.isFinite(qty) || qty <= 0 || qty > available;

  const quantityError =
    qty > available
      ? t("Exceeds available stock")
      : checked && invalidQty
        ? t("Please enter a valid quantity")
        : undefined;
  const destinationError = checked && !toLocationId ? t("Choose where the stock goes.") : undefined;

  const submit = async () => {
    if (!toLocationId || invalidQty) {
      setChecked(true);
      document.getElementById(toLocationId ? "transfer-qty" : "transfer-to-location")?.focus();
      return;
    }
    setBusy(true);
    try {
      const serials = serialsText.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
      // "LOT-A x 5" or "LOT-A 5" per line
      const lots = lotsText
        .split(/\n+/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const m = line.match(/^(.+?)[\s×x]+([\d.,]+)$/i);
          return m
            ? { lotNumber: m[1].trim(), quantity: Number(m[2].replace(",", ".")) }
            : { lotNumber: line, quantity: qty };
        });
      const result = await transferStock(
        item.id,
        toLocationId,
        qty,
        notes.trim() || undefined,
        item.trackingMode === "serial" && serials.length
          ? { serials }
          : item.trackingMode === "lot" && lots.length
            ? { lots }
            : undefined,
      );
      toast({
        title: t("Stock transferred"),
        description: `${qty} ${formatUnitLabel(item.unit)} · ${t("New stock")}: ${result.sourceStock}`,
        actions: [toastLinks.inventory()],
      });
      onUpdate();
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't transfer stock"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell
        title={t("Transfer stock")}
        description={`${item.name} (${item.sku})`}
        contentClassName="sm:max-w-lg"
      >
        {/* Not a <form>: the destination's options load after the dialog opens,
            and a Select inside a form drops a value it has no option for yet. */}
        <div className="space-y-4">
          <StockFigures
            items={[
              {
                label: t("Available at source"),
                value: `${formatNumber(available)} ${formatUnitLabel(item.unit)}`,
              },
              {
                label: t("Left at source"),
                value: `${formatNumber(Number.isFinite(qty) ? available - qty : available)} ${formatUnitLabel(item.unit)}`,
                tone: qty > available ? "danger" : undefined,
              },
            ]}
          />

          <div className="space-y-1.5">
            {/* The item's own location is not a destination. */}
            <LocationSelect
              value={toLocationId}
              onChange={setToLocationId}
              label={t("Destination location")}
              id="transfer-to-location"
              showQuickAdd={false}
              excludeId={item.locationId ?? undefined}
            />
            {destinationError ? <FieldError>{destinationError}</FieldError> : null}
          </div>

          <Field>
            <FieldLabel htmlFor="transfer-qty">
              {t("Quantity")}{" "}
              <span className="kleaf-dialog-required">*</span>
            </FieldLabel>
            <div className="flex items-center gap-2">
              <Input
                id="transfer-qty"
                type="number"
                min="0"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                aria-required="true"
                aria-invalid={quantityError ? true : undefined}
                aria-describedby={quantityError ? "transfer-qty-error" : undefined}
              />
              <span className="shrink-0 text-sm text-muted-foreground">
                {formatUnitLabel(item.unit)}
              </span>
            </div>
            {quantityError ? <FieldError id="transfer-qty-error">{quantityError}</FieldError> : null}
          </Field>

          {item.trackingMode === "serial" ? (
            <Field>
              <FieldLabel htmlFor="transfer-serials">
                {t("Serial numbers")} <span className="kleaf-dialog-required">*</span>
              </FieldLabel>
              <Textarea
                id="transfer-serials"
                value={serialsText}
                onChange={(e) => setSerialsText(e.target.value)}
                placeholder={t("One serial per line, matching the quantity")}
                rows={3}
              />
            </Field>
          ) : null}
          {item.trackingMode === "lot" ? (
            <Field>
              <FieldLabel htmlFor="transfer-lots">
                {t("Lot allocations")} <span className="kleaf-dialog-required">*</span>
              </FieldLabel>
              <Textarea
                id="transfer-lots"
                value={lotsText}
                onChange={(e) => setLotsText(e.target.value)}
                placeholder={t("One per line: lot number x quantity")}
                rows={3}
              />
            </Field>
          ) : null}

          <Field>
            <FieldLabel htmlFor="transfer-notes">{t("Notes")}</FieldLabel>
            <Textarea
              id="transfer-notes"
              value={notes}
              placeholder={t("Optional")}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={2000}
              rows={2}
            />
          </Field>
        </div>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button type="button" onClick={() => void submit()} loading={busy} disabled={qty > available}>
            <ArrowsLeftRightIcon />
            {t("Transfer stock")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
};

export default StockTransferDialog;
