import { useState, type FormEvent, useId } from "react";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/input";
import { Field, FieldError, FieldLabel, NotesSection, useFieldRegistry, useFormFill } from "@/components/ui/field";
import { StockFigures } from "./StockFigures";
import { reconcileInventoryStockCount, type InventoryItem } from "./inventory-storage";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { formatQuantity, formatSignedQuantity, formatUnitLabel } from "@/lib/unit-options";
import { itemTitle } from "./inventory-ui";
import { CheckIcon } from "@/components/ui/phosphor-icons";
import { useSave } from "@/hooks/use-save";
import { QUANTITY_INPUT } from "@/shared/rounding";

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
  const [countedQuantity, setCountedQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const { saving: isSubmitting, save, conflictDialog } = useSave();

  useFormFill(open, [item], () => {
    if (!item) return;
    setCountedQuantity(String(item.currentStock ?? 0));
    setNotes("");
  });

  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      setCountedQuantity("");
      setNotes("");
      onClose();
    }
  };


  const parsedCount = Number.parseFloat(countedQuantity);
  const countedValue = Number.isFinite(parsedCount) ? parsedCount : 0;
  const variance = item ? countedValue - (item.currentStock ?? 0) : 0;
  const isInvalid = !Number.isFinite(parsedCount) || parsedCount < 0;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!item) return;
    if (isInvalid) {
      // Said under the field (below); the count goes nowhere until it is a number.
      fields.focus("countedQuantity");
      return;
    }

    await save(
      async (atVersion) => {
        const target = atVersion != null ? { ...item, version: atVersion } : item;
        const { currentStock } = await reconcileInventoryStockCount(target, countedValue, {
          notes: notes.trim() || undefined,
        });
        toast({
          title: t("Changes saved"),
          description: t("Stock count reconciled. New stock: {{stock}}", { stock: formatQuantity(currentStock, item.unit) }),
          actions: [toastLinks.inventory()],
        });
      },
      {
        silent: true,
        onSaved: () => {
          onSaved?.();
          handleOpenChange(false);
        },
        onReload: () => handleOpenChange(false),
      },
    );
  };

  return (
    <>
    <FormDialogShell fields={fields}
      open={open}
      onClose={() => handleOpenChange(false)}
      size="xl"
      title={t("Stock count")}
      description={
        item
          ? itemTitle(item)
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
                  label: t("Recorded stock"),
                  value: formatQuantity(item.currentStock, item.unit),
                },
                {
                  label: t("Variance"),
                  value: formatSignedQuantity(variance, item.unit),
                  tone: variance < 0 ? "danger" : undefined,
                },
              ]}
            />

            <Field name="countedQuantity">
              <FieldLabel htmlFor={`${uid}-countedQuantity`} required>
                {t("Counted quantity")}
              </FieldLabel>
              <div className="flex items-center gap-2">
                <NumberInput
                  id={`${uid}-countedQuantity`}
                  {...QUANTITY_INPUT}
                  min={0}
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

            <NotesSection value={notes} onChange={setNotes} />
          </div>

          <FormDialogFooter cancel="Cancel" busy={isSubmitting}>
            <Button onClick={onSubmit} type="submit" loading={isSubmitting} disabled={isInvalid}>
              <CheckIcon />
              {t("Reconcile count")}
            </Button>
          </FormDialogFooter>
        </div>
      ) : null}
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default StockCountDialog;
