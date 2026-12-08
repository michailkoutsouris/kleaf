import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { ProductPicker } from "@/components/ui/product-picker";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { ArrowLeftIcon, PencilIcon, PlusIcon, FloppyDiskIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { formatMoney } from "@/shared/currency";
import {
  deletePriceList,
  savePriceList,
  type PriceListRecord,
} from "@/lib/price-lists-storage";

interface CatalogOption {
  id: string;
  customName?: string | null;
  defaultPrice?: number | null;
}

interface TierRow {
  catalogItemId: string;
  minQuantity: string;
  unitPrice: string;
}

interface EditorState {
  id?: string;
  version?: number;
  name: string;
  adjustmentPercent: string;
  pricesIncludeTax: boolean;
  notes: string;
  tiers: TierRow[];
}

/** Manage customer price lists: per-item quantity-break tiers plus a
 *  %-adjustment fallback applied to every other catalog item. */
export function PriceListsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const { pricesIncludeTax: catalogPricesIncludeTax } = useTaxSettings();
  const { data: listData } = useRpcQuery<PriceListRecord[]>(
    api.priceLists.listPriceLists,
    {},
    { enabled: open },
  );
  const { data: catalogData } = useRpcQuery<CatalogOption[]>(
    api.catalog.listCatalogItems,
    {},
    { enabled: open },
  );
  const lists = useMemo(() => listData ?? [], [listData]);
  const { currencyCode } = useOrganizationCurrency();
  const catalog = useMemo(() => catalogData ?? [], [catalogData]);
  const productItems = useMemo(
    () =>
      catalog.map((c) => ({
        id: c.id,
        name: c.customName || c.id,
        details: [typeof c.defaultPrice === "number" && formatMoney(c.defaultPrice, currencyCode)],
      })),
    [catalog, currencyCode],
  );
  const catalogName = (id: string) =>
    catalog.find((c) => c.id === id)?.customName || id;

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [busy, setBusy] = useState(false);

  const patch = (p: Partial<EditorState>) =>
    setEditor((e) => (e ? { ...e, ...p } : e));
  const patchTier = (index: number, p: Partial<TierRow>) =>
    setEditor((e) =>
      e
        ? { ...e, tiers: e.tiers.map((row, i) => (i === index ? { ...row, ...p } : row)) }
        : e,
    );

  const openEditor = (list?: PriceListRecord) => {
    setEditor(
      list
        ? {
            id: list.id,
            version: list.version,
            name: list.name,
            adjustmentPercent: String(list.adjustmentPercent ?? 0),
            pricesIncludeTax: list.pricesIncludeTax,
            notes: list.notes ?? "",
            tiers: list.items.map((i) => ({
              catalogItemId: i.catalogItemId,
              minQuantity: String(i.minQuantity),
              unitPrice: String(i.unitPrice),
            })),
          }
        : { name: "", adjustmentPercent: "0", pricesIncludeTax: catalogPricesIncludeTax, notes: "", tiers: [] },
    );
  };

  const validTiers = (editor?.tiers ?? []).filter(
    (r) => r.catalogItemId && Number(r.unitPrice) >= 0 && r.unitPrice !== "",
  );
  const editorValid = Boolean(editor?.name.trim());

  const onSave = async () => {
    if (!editor) return;
    setBusy(true);
    try {
      await savePriceList({
        id: editor.id,
        version: editor.version,
        name: editor.name.trim(),
        adjustmentPercent: Number(editor.adjustmentPercent) || 0,
        pricesIncludeTax: editor.pricesIncludeTax,
        notes: editor.notes.trim() || undefined,
        items: validTiers.map((r) => ({
          catalogItemId: r.catalogItemId,
          minQuantity: Math.max(1, Number(r.minQuantity) || 1),
          unitPrice: Number(r.unitPrice),
        })),
      });
      toast({ title: t("Price list saved") });
      setEditor(null);
    } catch (err) {
      toast({
        title: t("Couldn't save the price list"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async (list: PriceListRecord) => {
    try {
      await deletePriceList(list.id);
      toast({ title: t("Price list deleted"), actions: [toastLinks.history()] });
    } catch (err) {
      toast({
        title: t("Couldn't delete the price list"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) { setEditor(null); onClose(); } }}>
      <FormDialogShell
        title={editor ? (editor.id ? t("Edit price list") : t("New price list")) : t("Price lists")}
        description={t("Customer-specific prices: per-item quantity tiers plus a % adjustment for everything else.")}
        contentClassName="sm:max-w-2xl"
      >
        {editor ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="pls-name">
                  {t("Name")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="pls-name"
                  value={editor.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder={t("e.g. Wholesale")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="pls-adjust">{t("Adjustment %")}</FieldLabel>
                <Input
                  id="pls-adjust"
                  type="number"
                  min={-100}
                  max={1000}
                  step="0.1"
                  value={editor.adjustmentPercent}
                  onChange={(e) => patch({ adjustmentPercent: e.target.value })}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("Applied to items without a tier below. −10 means 10% discount.")}
                </p>
              </Field>
              <Field>
                <FieldLabel htmlFor="pls-tax-included">{t("Prices include tax")}</FieldLabel>
                <Switch
                  id="pls-tax-included"
                  checked={editor.pricesIncludeTax}
                  onCheckedChange={(checked) => patch({ pricesIncludeTax: checked })}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("Turn off for a list whose prices are before tax, such as a wholesale list.")}
                </p>
              </Field>
            </div>

            <div className="space-y-2">
              <FieldLabel className="mx-[var(--radius-md)]">{t("Item price tiers")}</FieldLabel>
              {editor.tiers.map((row, index) => (
                <div key={index} className="grid grid-cols-[1fr_92px_120px_auto] items-end gap-2">
                  <ProductPicker
                    aria-label={t("Catalog item")}
                    items={productItems}
                    value={row.catalogItemId || undefined}
                    onChange={(v) => v && patchTier(index, { catalogItemId: v })}
                    allowClear={false}
                    placeholder={t("Select a catalog item")}
                    searchPlaceholder={t("Search catalog items...")}
                  />
                  <Input
                    type="number"
                    min={1}
                    step="1"
                    value={row.minQuantity}
                    onChange={(e) => patchTier(index, { minQuantity: e.target.value })}
                    aria-label={t("From quantity")}
                    placeholder={t("Qty ≥")}
                  />
                  <MoneyInput
                    value={row.unitPrice}
                    onChange={(e) => patchTier(index, { unitPrice: e.target.value })}
                    aria-label={t("Unit price")}
                  />
                  <DataTableIconActionButton
                    type="button"
                    tone="danger"
                    onClick={() => patch({ tiers: editor.tiers.filter((_, i) => i !== index) })}
                    aria-label={t("Remove line")}
                  >
                    <TrashIcon className="h-4 w-4" />
                  </DataTableIconActionButton>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  patch({
                    tiers: [
                      ...editor.tiers,
                      { catalogItemId: "", minQuantity: "1", unitPrice: "" },
                    ],
                  })
                }
              >
                <PlusIcon className="mr-1 h-4 w-4" />
                {t("Add tier")}
              </Button>
            </div>

            <Field>
              <FieldLabel htmlFor="pls-notes">{t("Notes")}</FieldLabel>
              <Textarea
                id="pls-notes"
                rows={2}
                value={editor.notes}
                onChange={(e) => patch({ notes: e.target.value })}
              />
            </Field>
          </div>
        ) : (
          <div className="space-y-1">
            {lists.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                {t("No price lists yet. Create one and assign it to customers.")}
              </p>
            ) : (
              <ul className="divide-y">
                {lists.map((list) => (
                  <li key={list.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{list.name}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        {list.adjustmentPercent ? `${list.adjustmentPercent > 0 ? "+" : ""}${list.adjustmentPercent}%` : t("No adjustment")}
                        {" · "}
                        {list.pricesIncludeTax ? t("Tax included") : t("Tax excluded")}
                        {" · "}
                        {list.items.length} {t("tiers")}
                        {list.items.length > 0
                          ? ` (${[...new Set(list.items.map((i) => catalogName(i.catalogItemId)))].slice(0, 3).join(", ")})`
                          : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <DataTableIconActionButton
                        type="button"
                        onClick={() => openEditor(list)}
                        aria-label={t("Edit price list")}
                        title={t("Edit price list")}
                      >
                        <PencilIcon className="h-4 w-4" />
                      </DataTableIconActionButton>
                      <DataTableIconActionButton
                        type="button"
                        tone="danger"
                        onClick={() => onDelete(list)}
                        aria-label={t("Delete price list")}
                        title={t("Delete price list")}
                      >
                        <TrashIcon className="h-4 w-4" />
                      </DataTableIconActionButton>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <FormDialogFooter>
          {editor ? (
            <>
              <Button variant="outline" onClick={() => setEditor(null)} disabled={busy}>
                <ArrowLeftIcon />
                {t("Back")}
              </Button>
              <Button onClick={onSave} disabled={busy || !editorValid}>
                {editor.id ? <FloppyDiskIcon /> : <PlusIcon />}
                {editor.id ? t("Update price list") : t("Create price list")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>
                <XIcon />
                {t("Close")}
              </Button>
              <Button onClick={() => openEditor()}>
                <PlusIcon className="mr-1 h-4 w-4" />
                {t("New price list")}
              </Button>
            </>
          )}
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
