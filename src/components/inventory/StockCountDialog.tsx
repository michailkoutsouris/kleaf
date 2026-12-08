import { useEffect, useState, type FormEvent, useId } from "react";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldLabel, useFieldRegistry } from "@/components/ui/field";
import { StockFigures } from "@/components/inventory/StockFigures";
import { Textarea } from "@/components/ui/textarea";
import { formatNumber } from "@/lib/formats";
import {
  reconcileInventoryStockCount,
  type InventoryItem,
} from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { formatUnitLabel } from "@/lib/unit-options";
import { XIcon, CheckIcon } from "@/components/ui/phosphor-icons";

interface StockCountDialogProps {
  open: boolean;
  onClose: () => void;
  item: InventoryItem | null;
  onSaved?: () => void;
}


const StockCountDialog = ({
  open,
  onClose,
  item,
  onSaved,
}: StockCountDialogProps) => {
  const uid = useId();
  const fields = useFieldRegistry();
  const { toast } = useToast();
  const [countedQuantity, setCountedQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open && item) {
      setCountedQuantity(String(item.currentStock ?? 0));
      setNotes("");
    }
  }, [item, open]);

  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      setCountedQuantity("");
      setNotes("");
      onClose();
    }
  };


  const parsedCount = Number.parseFloat(countedQuantity);
  const countedValue = Number.isFinite(parsedCount) ? parsedCount : 0;
  const variance = item ? countedValue - Number(item.currentStock ?? 0) : 0;
  const isInvalid = !Number.isFinite(parsedCount) || parsedCount < 0;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!item) return;
    if (isInvalid) {
      // Said under the field (below); the count goes nowhere until it is a number.
      fields.focus("countedQuantity");
      return;
    }

    setIsSubmitting(true);
    try {
      await reconcileInventoryStockCount(item.id, countedValue, {
        notes: notes.trim() || undefined,
      });
      toast({
        title: t("Changes saved"),
        description: `${t("Stock count reconciled successfully")}. ${t("New stock")}: ${formatNumber(countedValue)} ${formatUnitLabel(item.unit)}`,
        actions: [toastLinks.inventory()],
      });
      onSaved?.();
      handleOpenChange(false);
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to reconcile stock count"),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <FormDialogShell fields={fields}
      open={open}
      onClose={() => handleOpenChange(false)}
      size="xl"
      title={t("Stock Count")}
      description={
        item
          ? `${item.name} (${item.sku})`
          : t("Reconcile physical stock with recorded inventory")
      }
    >
      {item ? (
        <div>
          <div className="space-y-4">
            {/* What the books say, and how far the count is from it. */}
            <StockFigures
              items={[
                {
                  label: t("Recorded Stock"),
                  value: `${formatNumber(item.currentStock)} ${formatUnitLabel(item.unit)}`,
                },
                {
                  label: t("Variance"),
                  value: `${variance > 0 ? "+" : ""}${formatNumber(variance)} ${formatUnitLabel(item.unit)}`,
                  tone: variance < 0 ? "danger" : undefined,
                },
              ]}
            />

            <Field name="countedQuantity">
              <FieldLabel htmlFor={`${uid}-countedQuantity`}>
                {t("Counted Quantity")} <span className="kleaf-dialog-required">*</span>
              </FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id={`${uid}-countedQuantity`}
                  type="number"
                  min="0"
                  step="0.01"
                  value={countedQuantity}
                  onChange={(event) => setCountedQuantity(event.target.value)}
                  aria-required="true"
                  aria-invalid={isInvalid ? true : undefined}
                  aria-describedby={isInvalid ? `${uid}-countedQuantity-error` : undefined}
                />
                <span className="shrink-0 text-sm text-muted-foreground">
                  {formatUnitLabel(item.unit)}
                </span>
              </div>
              {isInvalid ? (
                <FieldError id={`${uid}-countedQuantity-error`}>{t("Counted quantity must be zero or greater")}</FieldError>
              ) : null}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-stockCountNotes`}>
                {t("Notes")}
              </FieldLabel>
              <Textarea
                id={`${uid}-stockCountNotes`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder={t("Optional")}
                rows={2}
              />
            </Field>
          </div>

          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isSubmitting}
            >
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button onClick={onSubmit} type="submit" loading={isSubmitting} disabled={isInvalid}>
              <CheckIcon />
              {t("Reconcile Count")}
            </Button>
          </FormDialogFooter>
        </div>
      ) : null}
    </FormDialogShell>
  );
};

export default StockCountDialog;
