import { useState, useId } from "react";

import { useLocationPicker } from "@/components/locations/location-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel, useFieldRegistry, useFormFill } from "@/components/ui/field";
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
  onSaved?: () => void;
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
  onSaved,
}: StockTransferDialogProps) => {
  const uid = useId();
  const fields = useFieldRegistry();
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

  useFormFill(open, [item], () => {
    setChecked(false);
    setToLocationId("");
    setQuantity("1");
    setNotes("");
    setSerialsText("");
    setLotsText("");
  });

  // The item's own location is not a destination.
  const location = useLocationPicker({ value: toLocationId, onChange: setToLocationId, excludeId: item?.locationId ?? undefined });
  // Shown but not picked, the default is still where the stock goes; the server needs it named.
  const destination = toLocationId || location.defaultId || "";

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
  const destinationError = checked && !destination ? t("Choose where the stock goes.") : undefined;

  const submit = async () => {
    if (!destination || invalidQty) {
      setChecked(true);
      fields.focus(destination ? "transfer-qty" : "transfer-to-location");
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
        destination,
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
      onSaved?.();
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
    <FormDialogShell
      fields={fields}
      quickAdd={[location.quickAdd]}
      open={open}
      onClose={onClose}
      title={t("Transfer stock")}
      description={`${item.name} (${item.sku})`}
    >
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

        <EntityPicker
          {...location.picker}
          id={`${uid}-transfer-to-location`}
          name="transfer-to-location"
          label={t("Destination location")}
          required
          error={destinationError}
        />

        <Field name="transfer-qty">
          <FieldLabel htmlFor={`${uid}-transfer-qty`}>
            {t("Quantity")}{" "}
            <span className="kleaf-dialog-required">*</span>
          </FieldLabel>
          <div className="flex items-center gap-2">
            <Input
              id={`${uid}-transfer-qty`}
              type="number"
              min="0"
              step="any"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              aria-required="true"
              aria-invalid={quantityError ? true : undefined}
              aria-describedby={quantityError ? `${uid}-transfer-qty-error` : undefined}
            />
            <span className="shrink-0 text-sm text-muted-foreground">
              {formatUnitLabel(item.unit)}
            </span>
          </div>
          {quantityError ? <FieldError id={`${uid}-transfer-qty-error`}>{quantityError}</FieldError> : null}
        </Field>

        {item.trackingMode === "serial" ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-transfer-serials`}>
              {t("Serial numbers")} <span className="kleaf-dialog-required">*</span>
            </FieldLabel>
            <Textarea
              id={`${uid}-transfer-serials`}
              value={serialsText}
              onChange={(e) => setSerialsText(e.target.value)}
              placeholder={t("One serial per line, matching the quantity")}
              rows={3}
            />
          </Field>
        ) : null}
        {item.trackingMode === "lot" ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-transfer-lots`}>
              {t("Lot allocations")} <span className="kleaf-dialog-required">*</span>
            </FieldLabel>
            <Textarea
              id={`${uid}-transfer-lots`}
              value={lotsText}
              onChange={(e) => setLotsText(e.target.value)}
              placeholder={t("One per line: lot number x quantity")}
              rows={3}
            />
          </Field>
        ) : null}

        <Field>
          <FieldLabel htmlFor={`${uid}-transfer-notes`}>{t("Notes")}</FieldLabel>
          <Textarea
            id={`${uid}-transfer-notes`}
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
        <Button type="submit" onClick={() => void submit()} loading={busy} disabled={qty > available}>
          <ArrowsLeftRightIcon />
          {t("Transfer stock")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
};

export default StockTransferDialog;
