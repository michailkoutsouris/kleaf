import { useMemo, useState, useId } from "react";

import { Button } from "@/components/ui/button";
import { DataTableRowActions } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { EmptyState } from "@/components/ui/state";
import { InsetList, ListRow } from "@/components/ui/list";
import { useRowDelete } from "@/hooks/use-row-delete";
import { Field, FieldHint, FieldLabel, FieldRow, FieldSection, FieldToggle } from "@/components/ui/field";
import { LineItemActions, LineItemFields, LineItemList, LineItemRow } from "@/components/ui/line-items";
import { ProductPicker } from "@/components/ui/product-picker";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input, NumberInput } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { ArrowLeftIcon, PencilIcon, PlusIcon, FloppyDiskIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { toast } from "@/lib/toast";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { formatMoney } from "@/lib/formats";
import {
  deletePriceList,
  savePriceList,
  type PriceListRecord,
} from "./price-lists-storage";
import { errorToast } from "@/lib/errors";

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
  const uid = useId();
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
      errorToast(t("Couldn't save the price list"), err);
    } finally {
      setBusy(false);
    }
  };

  const remove = useRowDelete<PriceListRecord>(lists, (list) => deletePriceList(list.id), {
    rowId: (list) => list.id,
    name: (list) => list.name,
  });
  const askDelete = remove.ask;

  return (
    <>
      <FormDialogShell showsMoney
        open={open}
        onClose={() => { setEditor(null); onClose(); }}
        onBack={editor ? () => setEditor(null) : undefined}
        title={editor ? (editor.id ? t("Edit price list") : t("New price list")) : t("Price lists")}
        description={t("Customer-specific prices: per-item quantity tiers plus a % adjustment for everything else.")}
        size="2xl"
      >
        {editor ? (
          <div className="space-y-4">
            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-pls-name`} required>
                  {t("Name")}
                </FieldLabel>
                <Input
                  id={`${uid}-pls-name`}
                  value={editor.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder={t("e.g. Wholesale")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-pls-adjust`}>{t("Adjustment %")}</FieldLabel>
                <NumberInput
                  id={`${uid}-pls-adjust`}
                  min={-100}
                  max={1000}
                  step="0.1"
                  value={editor.adjustmentPercent}
                  onChange={(e) => patch({ adjustmentPercent: e.target.value })}
                />
                <FieldHint>{t("Applied to items without a tier below. −10 means 10% discount.")}</FieldHint>
              </Field>
            </FieldRow>
            <FieldToggle
              label={t("Prices include tax")}
              description={t("Turn off for a list whose prices are before tax, such as a wholesale list.")}
              htmlFor={`${uid}-pls-tax-included`}
            >
              <Switch
                id={`${uid}-pls-tax-included`}
                checked={editor.pricesIncludeTax}
                onCheckedChange={(checked) => patch({ pricesIncludeTax: checked })}
              />
            </FieldToggle>

            <FieldSection title={t("Item price tiers")} stacked>
              {editor.tiers.length > 0 ? (
                <LineItemList>
                  {editor.tiers.map((row, index) => (
                    <LineItemRow key={index}>
                      <LineItemFields className="grid-cols-[minmax(0,1fr)_5.5rem_8rem_auto]">
                        <ProductPicker
                          label={t("Catalog item")}
                          items={productItems}
                          value={row.catalogItemId}
                          onChange={(v) => v && patchTier(index, { catalogItemId: v })}
                        />
                        <Field>
                          <FieldLabel htmlFor={`${uid}-pls-tier-qty-${index}`}>{t("From quantity")}</FieldLabel>
                          <NumberInput
                            id={`${uid}-pls-tier-qty-${index}`}
                            min={1}
                            step="1"
                            value={row.minQuantity}
                            onChange={(e) => patchTier(index, { minQuantity: e.target.value })}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-pls-tier-price-${index}`}>{t("Unit price")}</FieldLabel>
                          <MoneyInput
                            id={`${uid}-pls-tier-price-${index}`}
                            value={row.unitPrice}
                            onChange={(e) => patchTier(index, { unitPrice: e.target.value })}
                          />
                        </Field>
                        <LineItemActions>
                          <IconActionButton
                            type="button"
                            tone="danger"
                            onClick={() => patch({ tiers: editor.tiers.filter((_, i) => i !== index) })}
                            aria-label={t("Remove line")}
                          >
                            <TrashIcon />
                          </IconActionButton>
                        </LineItemActions>
                      </LineItemFields>
                    </LineItemRow>
                  ))}
                </LineItemList>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="justify-self-start"
                onClick={() =>
                  patch({
                    tiers: [
                      ...editor.tiers,
                      { catalogItemId: "", minQuantity: "1", unitPrice: "" },
                    ],
                  })
                }
              >
                <PlusIcon />
                {t("Add tier")}
              </Button>
            </FieldSection>

            <Field>
              <FieldLabel htmlFor={`${uid}-pls-notes`}>{t("Notes")}</FieldLabel>
              <Textarea
                id={`${uid}-pls-notes`}
                rows={2}
                value={editor.notes}
                onChange={(e) => patch({ notes: e.target.value })}
              />
            </Field>
          </div>
        ) : (
          <div className="space-y-1">
            {lists.length === 0 ? (
              <EmptyState density="compact" title={t("No price lists yet. Create one and assign it to customers.")} />
            ) : (
              <InsetList>
                {lists.map((list) => (
                  <ListRow
                    key={list.id}
                    title={list.name}
                    description={
                      <>
                        {list.adjustmentPercent ? `${list.adjustmentPercent > 0 ? "+" : ""}${list.adjustmentPercent}%` : t("No adjustment")}
                        {" · "}
                        {list.pricesIncludeTax ? t("Tax included") : t("Tax excluded")}
                        {" · "}
                        {list.items.length === 1 ? t("1 tier") : t("{{count}} tiers", { count: list.items.length })}
                        {list.items.length > 0
                          ? ` (${[...new Set(list.items.map((i) => catalogName(i.catalogItemId)))].slice(0, 3).join(", ")})`
                          : ""}
                      </>
                    }
                    trailing={
                      <DataTableRowActions>
                        <IconActionButton type="button" onClick={() => openEditor(list)} aria-label={t("Edit price list")}>
                          <PencilIcon />
                        </IconActionButton>
                        <IconActionButton
                          type="button"
                          tone="danger"
                          onClick={() => askDelete(list)}
                          aria-label={t("Delete price list")}
                        >
                          <TrashIcon />
                        </IconActionButton>
                      </DataTableRowActions>
                    }
                  />
                ))}
              </InsetList>
            )}
          </div>
        )}
        {/* Each button a direct child: the footer registers the editor's save as the one Enter presses. */}
        <FormDialogFooter>
          {editor ? (
            <Button variant="outline" onClick={() => setEditor(null)} disabled={busy}>
              <ArrowLeftIcon />
              {t("Back")}
            </Button>
          ) : (
            <Button variant="outline" onClick={onClose}>
              <XIcon />
              {t("Close")}
            </Button>
          )}
          {editor ? (
            <Button type="submit" onClick={onSave} disabled={busy || !editorValid}>
              {editor.id ? <FloppyDiskIcon /> : <PlusIcon />}
              {editor.id ? t("Update price list") : t("Create price list")}
            </Button>
          ) : (
            <Button type="button" onClick={() => openEditor()}>
              <PlusIcon className="mr-1" />
              {t("New price list")}
            </Button>
          )}
        </FormDialogFooter>
      </FormDialogShell>
      <DeleteConfirmDialog {...remove.dialogProps} title={t("Delete price list")} />
    </>
  );
}
