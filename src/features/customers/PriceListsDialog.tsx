import { useMemo, useState, useId } from "react";

import { catalogPickerItem } from "@/features/products-services/catalog-picker";
import { Button } from "@/components/ui/button";
import { DataTableRowActions } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { EmptyState } from "@/components/ui/state";
import { InsetList, ListRow } from "@/components/ui/list";
import { useLineRows } from "@/hooks/use-line-rows";
import { useRowDelete } from "@/hooks/use-row-delete";
import { Field, FieldHint, FieldLabel, FieldRow, FieldSection, FieldToggle, NotesSection } from "@/components/ui/field";
import { LineItemActions, LineItemFields, LineItemList, LineItemRow } from "@/components/ui/line-items";
import { ProductPicker } from "@/components/ui/product-picker";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input, NumberInput } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { ArrowLeftIcon, PencilIcon, PlusIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { Switch } from "@/components/ui/switch";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { formatNumber } from "@/lib/formats";
import {
  deletePriceList,
  savePriceList,
  type PriceListRecord,
} from "./price-lists-storage";
import { useSave } from "@/hooks/use-save";
import { PRICE_LIST_MAX } from "@/shared/field-limits";
import { recordSavedToast } from "@/lib/record-toasts";
import { RECORD_WORDING } from "@/lib/record-wording";
import { PercentInput } from "@/components/ui/percent-input";

interface TierRow {
  catalogItemId: string;
  minQuantity: string;
  unitPrice: string;
}

const emptyTier = (): TierRow => ({ catalogItemId: "", minQuantity: "1", unitPrice: "" });

interface EditorState {
  id?: string;
  version?: number;
  name: string;
  adjustmentPercent: string;
  pricesIncludeTax: boolean;
  notes: string;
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
  const { data: listData } = useRpcQuery(
    api.priceLists.listPriceLists,
    {},
    { enabled: open },
  );
  const { data: catalogData } = useRpcQuery(
    api.catalog.listCatalogItems,
    {},
    { enabled: open },
  );
  const lists = useMemo(() => listData ?? [], [listData]);
  const { currencyCode } = useBusinessCurrency();
  const catalog = useMemo(() => catalogData ?? [], [catalogData]);
  const productItems = useMemo(
    () =>
      catalog.map((c) => catalogPickerItem(c, currencyCode)),
    [catalog, currencyCode],
  );
  const catalogName = (id: string) =>
    catalog.find((c) => c.id === id)?.customName || id;

  const [editor, setEditor] = useState<EditorState | null>(null);
  const tierRows = useLineRows(emptyTier, { keepOne: false });
  const { saving: busy, save, conflictDialog } = useSave();

  const patch = (p: Partial<EditorState>) =>
    setEditor((e) => (e ? { ...e, ...p } : e));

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
          }
        : { name: "", adjustmentPercent: "0", pricesIncludeTax: catalogPricesIncludeTax, notes: "" },
    );
    tierRows.reset(
      list
        ? list.items.map((i) => ({
            catalogItemId: i.catalogItemId,
            minQuantity: String(i.minQuantity),
            unitPrice: String(i.unitPrice),
          }))
        : [],
    );
  };

  const validTiers = tierRows.rows.filter(
    (r) => r.catalogItemId && Number(r.unitPrice) >= 0 && r.unitPrice !== "",
  );
  const editorValid = Boolean(editor?.name.trim());

  const onSave = async () => {
    if (!editor) return;
    const current = editor;
    await save(
      async (atVersion) => {
        await savePriceList({
          id: current.id,
          expectedVersion: atVersion ?? current.version,
          name: current.name.trim(),
          adjustmentPercent: Number(current.adjustmentPercent) || 0,
          pricesIncludeTax: current.pricesIncludeTax,
          notes: current.notes.trim() || undefined,
          items: validTiers.map((r) => ({
            catalogItemId: r.catalogItemId,
            minQuantity: r.minQuantity.trim() === "" ? undefined : Number(r.minQuantity),
            unitPrice: Number(r.unitPrice),
          })),
        });
        recordSavedToast("price_list", { isNew: !current.id, name: current.name.trim() });
      },
      {
        silent: true,
        errorTitle: t("Couldn't save the price list"),
        onSaved: () => setEditor(null),
        onReload: () => setEditor(null),
      },
    );
  };

  const remove = useRowDelete<PriceListRecord>(lists, (list, options) => deletePriceList(list.id, options), {
    kind: "price_list",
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
        title={editor ? (editor.id ? t(RECORD_WORDING.price_list.edit) : t(RECORD_WORDING.price_list.add)) : t("Price lists")}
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
                  maxLength={PRICE_LIST_MAX.name}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-pls-adjust`}>{t("Adjustment")}</FieldLabel>
                <PercentInput
                  id={`${uid}-pls-adjust`}
                  min={PRICE_LIST_MAX.adjustment.min}
                  max={PRICE_LIST_MAX.adjustment.max}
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
              {tierRows.rows.length > 0 ? (
                <LineItemList>
                  {tierRows.rows.map((row, index) => (
                    <LineItemRow key={row.key}>
                      <LineItemFields className="grid-cols-[minmax(0,1fr)_5.5rem_8rem_auto]">
                        <ProductPicker
                          id={`${uid}-pls-tier-item-${row.key}`}
                          label={t("Catalog item")}
                          items={productItems}
                          value={row.catalogItemId}
                          onChange={(v) => v && tierRows.update(index, { catalogItemId: v })}
                        />
                        <Field>
                          <FieldLabel htmlFor={`${uid}-pls-tier-qty-${row.key}`}>{t("From quantity")}</FieldLabel>
                          <NumberInput
                            id={`${uid}-pls-tier-qty-${row.key}`}
                            min={PRICE_LIST_MAX.tierMinQuantity}
                            step="1"
                            value={row.minQuantity}
                            onChange={(e) => tierRows.update(index, { minQuantity: e.target.value })}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-pls-tier-price-${row.key}`}>{t("Unit price")}</FieldLabel>
                          <MoneyInput
                            id={`${uid}-pls-tier-price-${row.key}`}
                            value={row.unitPrice}
                            onChange={(e) => tierRows.update(index, { unitPrice: e.target.value })}
                          />
                        </Field>
                        <LineItemActions>
                          <IconActionButton
                            type="button"
                            tone="danger"
                            onClick={() => tierRows.remove(index)}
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
                onClick={() => tierRows.add()}
              >
                <PlusIcon />
                {t("Add tier")}
              </Button>
            </FieldSection>

            <NotesSection value={editor.notes} onChange={(notes) => patch({ notes })} />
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
                        {list.adjustmentPercent
                          ? formatNumber(list.adjustmentPercent / 100, { style: "percent", signDisplay: "always", maximumFractionDigits: 2 })
                          : t("No adjustment")}
                        {" · "}
                        {list.pricesIncludeTax ? t("Tax included") : t("Tax excluded")}
                        {" · "}
                        {t("{{count}} tiers", { count: list.items.length })}
                        {list.items.length > 0
                          ? ` (${[...new Set(list.items.map((i) => catalogName(i.catalogItemId)))].slice(0, 3).join(", ")})`
                          : ""}
                      </>
                    }
                    trailing={
                      <DataTableRowActions>
                        <IconActionButton type="button" onClick={() => openEditor(list)} aria-label={t(RECORD_WORDING.price_list.edit)}>
                          <PencilIcon />
                        </IconActionButton>
                        <IconActionButton
                          type="button"
                          tone="danger"
                          onClick={() => askDelete(list)}
                          aria-label={t(RECORD_WORDING.price_list.delete)}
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
        <FormDialogFooter cancel={editor ? undefined : "Close"}>
          {editor ? (
            <Button variant="outline" onClick={() => setEditor(null)} disabled={busy}>
              <ArrowLeftIcon />
              {t("Back")}
            </Button>
          ) : null}
          {editor ? (
            <SaveButton isNew={!editor.id} onClick={onSave} loading={busy} disabled={!editorValid}>
              {editor.id ? t("Update price list") : t("Create price list")}
            </SaveButton>
          ) : (
            <Button type="button" onClick={() => openEditor()}>
              <PlusIcon className="mr-1" />
              {t(RECORD_WORDING.price_list.add)}
            </Button>
          )}
        </FormDialogFooter>
      </FormDialogShell>
      <DeleteConfirmDialog {...remove.dialogProps} title={t(RECORD_WORDING.price_list.delete)} />
      {conflictDialog}
    </>
  );
}
