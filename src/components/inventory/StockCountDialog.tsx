import { useEffect, useState, type FormEvent } from "react";
import { Dialog } from "@/components/ui/dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  reconcileInventoryStockCount,
  type InventoryItem,
} from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { t, getLanguage } from "@/lib/i18n";
import { formatUnitLabel } from "@/lib/unit-options";
import { cn } from "@/lib/utils";
import { ClipboardList, X, Check } from "@/components/ui/phosphor-icons";

interface StockCountDialogProps {
  open: boolean;
  onClose: () => void;
  item: InventoryItem | null;
  onUpdate: () => void;
}


const StockCountDialog = ({
  open,
  onClose,
  item,
  onUpdate,
}: StockCountDialogProps) => {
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

  const formatNumber = (num: number) =>
    new Intl.NumberFormat(
      getLanguage() === "el" ? "el-GR" : "en-US",
    ).format(num);

  const parsedCount = Number.parseFloat(countedQuantity);
  const countedValue = Number.isFinite(parsedCount) ? parsedCount : 0;
  const variance = item ? countedValue - Number(item.currentStock ?? 0) : 0;
  const isInvalid = !Number.isFinite(parsedCount) || parsedCount < 0;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!item) return;
    if (isInvalid) {
      toast({
        title: t("Couldn't save changes"),
        description: t("Counted quantity must be zero or greater"),
        variant: "destructive",
      });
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
      });
      onUpdate();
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
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <FormDialogShell
        module="inventory"
        contentClassName="max-w-xl"
        title={t("Stock Count")}
        description={
          item
            ? `${item.name} (${item.sku})`
            : t("Reconcile physical stock with recorded inventory")
        }
      >
        {item ? (
          <form onSubmit={onSubmit}>
            <div className="space-y-4">
              <div className="korvin-dialog-surface p-4 text-center">
                <div className="text-sm text-muted-foreground">
                  {t("Recorded Stock")}
                </div>
                <div className="text-3xl font-semibold">
                  {formatNumber(item.currentStock)} {formatUnitLabel(item.unit)}
                </div>
              </div>

              <Field>
                <FieldLabel htmlFor="countedQuantity">
                  {t("Counted Quantity")} <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <div className="flex gap-2">
                  <Input
                    id="countedQuantity"
                    type="number"
                    min="0"
                    step="0.01"
                    value={countedQuantity}
                    onChange={(event) => setCountedQuantity(event.target.value)}
                    className="text-lg font-medium"
                    required
                  />
                  <span className="korvin-dialog-surface flex items-center px-3 text-sm">
                    {formatUnitLabel(item.unit)}
                  </span>
                </div>
              </Field>

              <div
                className={cn(
                  "p-4 text-center",
                  variance < 0
                    ? "korvin-dialog-status-negative"
                    : "korvin-dialog-status-positive",
                )}
              >
                <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <ClipboardList className="h-4 w-4" />
                  {t("Variance")}
                </div>
                <div
                  className={cn(
                    "text-2xl font-semibold",
                    variance < 0
                      ? "korvin-dialog-status-negative-text"
                      : "korvin-dialog-status-positive-text",
                  )}
                >
                  {variance > 0 ? "+" : ""}
                  {formatNumber(variance)} {formatUnitLabel(item.unit)}
                </div>
              </div>

              <Field>
                <FieldLabel htmlFor="stockCountNotes">
                  {t("Notes")}
                </FieldLabel>
                <Textarea
                  id="stockCountNotes"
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
                <X />
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={isSubmitting || isInvalid}>
                <Check />
                {isSubmitting ? t("Saving...") : t("Reconcile Count")}
              </Button>
            </FormDialogFooter>
          </form>
        ) : null}
      </FormDialogShell>
    </Dialog>
  );
};

export default StockCountDialog;
