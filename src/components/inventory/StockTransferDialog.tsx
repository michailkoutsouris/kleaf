import { useEffect, useState, type FormEvent } from "react";

import { LocationSelect } from "@/components/locations/LocationSelect";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { ArrowsLeftRight, Loader2, X } from "@/components/ui/phosphor-icons";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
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
  // Unit tracking (strict): serial/lot detail for tracked items.
  const [serialsText, setSerialsText] = useState("");
  const [lotsText, setLotsText] = useState("");

  useEffect(() => {
    if (!open) return;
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

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!toLocationId || invalidQty) return;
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
        module="inventory"
        title={t("Transfer stock")}
        description={`${item.name} (${item.sku})`}
        contentClassName="sm:max-w-lg"
      >
        <form className="space-y-4" onSubmit={submit}>
          <div className="korvin-dialog-surface p-4 text-center">
            <div className="text-sm text-muted-foreground">
              {t("Available at source")}
            </div>
            <div className="text-3xl font-semibold">
              {available} {formatUnitLabel(item.unit)}
            </div>
          </div>

          <LocationSelect
            value={toLocationId}
            onChange={setToLocationId}
            label={t("Destination location")}
            id="transfer-to-location"
            showQuickAdd={false}
          />

          <Field>
            <FieldLabel htmlFor="transfer-qty">
              {t("Quantity")}{" "}
              <span className="korvin-dialog-required">*</span>
            </FieldLabel>
            <div className="flex items-center gap-2">
              <Input
                id="transfer-qty"
                type="number"
                min="0"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
              />
              <span className="text-sm text-muted-foreground">
                {formatUnitLabel(item.unit)}
              </span>
            </div>
            {qty > available ? (
              <p className="text-xs text-destructive">
                {t("Exceeds available stock")}
              </p>
            ) : null}
          </Field>

          {item.trackingMode === "serial" ? (
            <Field>
              <FieldLabel htmlFor="transfer-serials">
                {t("Serial numbers")} <span className="korvin-dialog-required">*</span>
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
                {t("Lot allocations")} <span className="korvin-dialog-required">*</span>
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

          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={busy}
            >
              <X />
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={busy || invalidQty || !toLocationId}>
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowsLeftRight />
              )}
              {busy ? t("Transferring…") : t("Transfer stock")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
};

export default StockTransferDialog;
