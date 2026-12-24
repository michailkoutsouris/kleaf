import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { relatedListPreset } from "@/components/ui/data-table/related";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import {
  DataTableExpandButton,
  DataTableExpandedPanel,
} from "@/components/ui/data-table/data-table-expansion";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Badge } from "@/components/ui/badge";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DATA_TABLE_TRUNCATE_CLASS } from "@/components/ui/data-table/data-table-styles";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePrimaryText,
  DataTablePlaceholder,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DocumentLines } from "@/components/documents/DocumentLines";
import { documentWording, lineName } from "@/shared/document-wording";
import { csvAmount, formatDate, formatMoney, formatNumber, useDisplayMemo } from "@/lib/formats";
import type { Customer } from "@/features/customers/customers-storage";
import type { CustomerSaleRecord } from "./sales-storage";
import { recordNote } from "@/lib/record-source";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { labelValue, t, useLanguage } from "@/lib/i18n";
import { pickWording } from "@/shared/tax-engine";
import { InvoiceIcon, PencilIcon } from "@/components/ui/phosphor-icons";
import { PAYMENT_METHOD, PAYMENT_STATUS } from "@/lib/payment-vocabularies";
import { CUSTOMER_TYPE } from "@/features/customers/customer-ui";
import { owed } from "@/shared/balances";
import { roundQuantity } from "@/shared/rounding";
import { saleTotal } from "@/shared/sale-returns";
import { customerDisplayName } from "@/shared/customer-name";
import { customerOrWalkIn, walkInLabel } from "@/lib/walk-in";
import { RECORD_WORDING } from "@/lib/record-wording";


interface CustomerSalesReportProps {
  customers: Customer[];
  sales: CustomerSaleRecord[];
  /** Sales being deleted: their rows step back until the list is read again. */
  pendingRowIds?: ReadonlySet<string>;
  onEditSale?: (sale: CustomerSaleRecord) => void;
  onSendForInvoicing?: (sale: CustomerSaleRecord) => void;
  /** The row's menu of rarer actions (SaleActionsMenu). */
  moreActions?: (sale: CustomerSaleRecord) => ReactNode;
  /** One customer's sales (relatedListPreset): no customer columns, no toolbar. */
  related?: boolean;
  /** The line shown when there are no rows (a related list). */
  emptyLabel?: string;
  /** The first read is running: skeleton rows under the header. */
  loading?: boolean;
  /** The read failed and there is nothing to show. */
  error?: ReactNode;
  onRetry?: () => void;
}

/** A sale's amount in the currency it was made in. */
const money = (sale: CustomerSaleRecord, amount: number | null | undefined, fallbackCurrency?: string | null) =>
  formatMoney(amount, sale.currency ?? fallbackCurrency);

/** How much of a sale's line came back, in words; empty when none did. */
const returnedOf = (sale: CustomerSaleRecord, lineId: string) => {
  const quantity = roundQuantity(sale.returns.flatMap((one) => one.items).reduce((sum, item) => (item.saleItemId === lineId ? sum + item.quantity : sum), 0));
  return quantity > 0 ? labelValue(t("Returned"), formatNumber(quantity)) : "";
};

const customerTypeOf = (customer: Customer | undefined) =>
  customer ? (customer.customerType === "business" ? "business" : "individual") : "";

const CustomerSalesReport = ({
  customers,
  sales,
  pendingRowIds,
  onEditSale,
  onSendForInvoicing,
  moreActions,
  related = false,
  emptyLabel,
  loading,
  error,
  onRetry,
}: CustomerSalesReportProps) => {
  const language = useLanguage();
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const customerLookup = useMemo(() => {
    const map = new Map<string, Customer>();
    customers.forEach((customer) => {
      map.set(customer.id, customer);
    });
    return map;
  }, [customers]);
  const saleCustomer = useCallback(
    (sale: CustomerSaleRecord) =>
      typeof sale.customerId === "string" ? customerLookup.get(sale.customerId) : undefined,
    [customerLookup],
  );
  const saleCustomerNames = useCallback(
    (sale: CustomerSaleRecord) => ({ label: customerOrWalkIn(sale.customerName), other: sale.customerOtherName }),
    [],
  );

  const canManageRows = Boolean(onEditSale || onSendForInvoicing || moreActions);

  const columns = useDisplayMemo<ColumnDef<CustomerSaleRecord>[]>(() => {
    const defs: ColumnDef<CustomerSaleRecord>[] = [
      {
        id: "expand",
        header: () => <span className="sr-only">{t("Sale items")}</span>,
        cell: ({ row }) =>
          row.getCanExpand() ? (
            <DataTableExpandButton
              expanded={row.getIsExpanded()}
              aria-controls={`sale-${row.original.id}-items`}
              onClick={() => row.toggleExpanded()}
            />
          ) : null,
        enableSorting: false,
        enableHiding: false,
        size: 44,
      },
      {
        id: "saleId",
        accessorKey: "id",
        cell: ({ row }) => (
          <DataTableCodeText>{row.original.id}</DataTableCodeText>
        ),
        sortingFn: (a, b) =>
          a.original.id
            .toLowerCase()
            .localeCompare(b.original.id.toLowerCase(), undefined, {
              sensitivity: "base",
            }),
        meta: {
          label: t("Sale ID"),
          variant: "text",
          search: (sale) => [sale.id, sale.customerName, sale.customerOtherName, sale.date ? formatDate(sale.date) : undefined],
          searchAmounts: (sale) => [sale.amount],
          placeholder: t(RECORD_WORDING.customer_sale.search),
        },
        enableHiding: false,
      },
      {
        id: "date",
        accessorKey: "date",
        cell: ({ row }) =>
          row.original.date ? (
            <DataTableDateText>{formatDate(row.original.date)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        sortingFn: (a, b) =>
          (a.original.date ? new Date(a.original.date).getTime() : 0) -
          (b.original.date ? new Date(b.original.date).getTime() : 0),
        meta: { label: t("Date") },
      },
      {
        id: "customer",
        // "" is a customer-less sale's value, as in every faceted filter.
        accessorFn: (sale) => sale.customerId?.toString() ?? "",
        cell: ({ row }) => {
          const { label, other } = saleCustomerNames(row.original);
          return (
            // One line: the other name follows the label, and is in the tooltip when cut.
            <DataTableTextStack className={DATA_TABLE_TRUNCATE_CLASS} title={other ? `${label} · ${other}` : undefined}>
              <DataTablePrimaryText className="shrink-0">{label}</DataTablePrimaryText>
              {other ? <DataTableSecondaryText>{other}</DataTableSecondaryText> : null}
            </DataTableTextStack>
          );
        },
        sortingFn: (a, b) =>
          saleCustomerNames(a.original).label.localeCompare(saleCustomerNames(b.original).label, undefined, {
            sensitivity: "base",
          }),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Customer"),
          exportValue: (sale) => saleCustomerNames(sale).label,
          variant: "multiSelect",
          options: [
            { value: "", label: walkInLabel() },
            ...customers.map((customer) => ({
              value: customer.id.toString(),
              label: customerDisplayName(customer),
            })),
          ],
        },
      },
      {
        id: "type",
        accessorFn: (sale) => customerTypeOf(saleCustomer(sale)),
        cell: ({ getValue }) => {
          const customerType = getValue<string>();
          return customerType === "" ? (
            <DataTablePlaceholder />
          ) : (
            <DataTableSecondaryText>{CUSTOMER_TYPE.label(customerType)}</DataTableSecondaryText>
          );
        },
        enableSorting: false,
        meta: {
          label: t("Type"),
          exportValue: (sale) => {
            const customerType = customerTypeOf(saleCustomer(sale));
            return customerType ? CUSTOMER_TYPE.label(customerType) : "";
          },
        },
      },
      {
        id: "items",
        accessorFn: (sale) => sale.items?.length ?? 0,
        cell: ({ row }) => {
          const sale = row.original;
          return (
            <DataTableNumericText>
              {formatNumber(sale.items?.length ?? 0)}
            </DataTableNumericText>
          );
        },
        enableSorting: false,
        meta: { label: t("Items"), align: "right" },
      },
      {
        // Filter-only (hidden through initialState.columnVisibility): what is still owed on the sale.
        id: "paymentStatus",
        accessorFn: (sale) => sale.paymentStatus,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Payment status"),
          variant: "multiSelect",
          options: PAYMENT_STATUS.options(),
        },
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "amount",
        accessorFn: (sale) => sale.amount || 0,
        cell: ({ row }) => {
          const sale = row.original;
          const left = saleTotal(sale, sale.currency);
          const open = left > 0 && (sale.paymentStatus === "unpaid" || sale.paymentStatus === "partial");
          return (
            // Only a sale that is still owed carries a badge: paid is the rule.
            <div className="flex items-center justify-end gap-2">
              {open ? (
                <Badge tone="warning">
                  {sale.paymentStatus === "unpaid"
                    ? t("Unpaid")
                    : labelValue(
                        t("Outstanding"),
                        money(sale, owed(left, sale.paidAmount ?? null, sale.paymentStatus, sale.currency ?? businessCurrency), businessCurrency),
                      )}
                </Badge>
              ) : null}
              <DataTableAmountText>{money(sale, sale.amount, businessCurrency)}</DataTableAmountText>
            </div>
          );
        },
        sortingFn: (a, b) =>
          (a.original.amount || 0) - (b.original.amount || 0),
        meta: { label: t("Amount"), align: "right", money: true },
      },
      {
        // What came back of it: shown once something did (the effect below).
        id: "returned",
        accessorFn: (sale) => (sale.returns.length > 0 ? "returned" : ""),
        cell: ({ row }) =>
          row.original.returns.length > 0 ? <DataTableAmountText>{money(row.original, -row.original.returnedAmount, businessCurrency)}</DataTableAmountText> : <DataTablePlaceholder />,
        enableSorting: false,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Returned"),
          align: "right",
          money: true,
          variant: "multiSelect",
          options: [{ value: "returned", label: t("With returns") }],
          exportValue: (sale) => (sale.returns.length > 0 ? csvAmount(-sale.returnedAmount, sale.currency ?? businessCurrency) : ""),
        },
      },
      {
        id: "payment",
        accessorFn: (sale) => sale.paymentMethod || "",
        cell: ({ row }) => {
          const sale = row.original;
          const method = sale.paymentMethod;
          const PaymentIcon = PAYMENT_METHOD.icon(method);
          return (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              {PaymentIcon ? (
                <PaymentIcon aria-hidden className="h-4 w-4 text-muted-foreground" />
              ) : null}
              <span className="capitalize">{PAYMENT_METHOD.label(method)}</span>
            </span>
          );
        },
        sortingFn: (a, b) =>
          (a.original.paymentMethod || "")
            .toLowerCase()
            .localeCompare(
              (b.original.paymentMethod || "").toLowerCase(),
              undefined,
              { sensitivity: "base" },
            ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Payment method"),
          // Short in the header, whole in the filter.
          headerLabel: t("Payment"),
          variant: "multiSelect",
          options: PAYMENT_METHOD.options(),
        },
      },
      {
        id: "notes",
        accessorFn: (sale) => recordNote(sale) ?? "",
        cell: ({ row }) => {
          const saleNotes = recordNote(row.original);
          return saleNotes ? <DataTableSecondaryText>{saleNotes}</DataTableSecondaryText> : <DataTablePlaceholder />;
        },
        enableSorting: false,
        meta: { label: t("Notes"), truncate: true },
      },
    ];

    if (canManageRows) {
      defs.push(
        rowActionsColumn<CustomerSaleRecord>(
          (sale) => (
            <>
              {onSendForInvoicing ? (
                <IconActionButton onClick={() => onSendForInvoicing(sale)} aria-label={t("Send for invoicing")}>
                  <InvoiceIcon />
                </IconActionButton>
              ) : null}
              {onEditSale ? (
                <IconActionButton onClick={() => onEditSale(sale)} aria-label={t(RECORD_WORDING.customer_sale.edit)}>
                  <PencilIcon />
                </IconActionButton>
              ) : null}
              {moreActions?.(sale)}
            </>
          ),
          { buttons: 3 },
        ),
      );
    }

    return defs;
  }, [
    canManageRows,
    saleCustomer,
    saleCustomerNames,
    customers,
    onEditSale,
    moreActions,
    onSendForInvoicing,
    businessCurrency,
  ]);

  const preset = relatedListPreset(related, ["customer", "type"], { paymentStatus: false, type: false, items: false });
  const table = useDataTable({
    data: sales,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "date", desc: true }],
      // The buyer's type and the line count are a click away, under Columns.
      columnVisibility: preset.columnVisibility,
    },
    getRowCanExpand: (row) => Boolean(row.original.items?.length),
  });
  const anyReturned = sales.some((sale) => sale.returns.length > 0);
  useEffect(() => table.setColumnVisibility((shown) => ({ ...shown, returned: anyReturned })), [table, anyReturned]);

  return (
    <DataTable
      table={table}
      loading={loading}
      error={error}
      onRetry={onRetry}
      emptyContent={emptyLabel ?? t("No sales match your filters")}
      pendingRowIds={pendingRowIds}
      renderExpandedRow={(sale) => (
        <DataTableExpandedPanel
          id={`sale-${sale.id}-items`}
          title={t("Sale items")}
          count={sale.items?.length ?? 0}
        >
          <DocumentLines
            expanded
            money={(value: number) => money(sale, value)}
            columns={{ discount: true, tax: true }}
            lines={(sale.items ?? []).map((item, index) => ({
              key: item.id ?? `${item.catalogItemId}-${index}`,
              name: lineName([item.name, item.notes], documentWording(language), sale.sourceType),
              detail: returnedOf(sale, item.id) || item.catalogItemId,
              quantity: item.quantity,
              unit: item.unitLabel,
              unitPrice: item.unitPrice,
              discountAmount: item.discountAmount,
              taxAmount: item.taxAmount,
              taxDetail: item.taxes?.length
                ? item.taxes
                    .map((tax) => {
                      const note = pickWording(tax.note, language);
                      return note ? labelValue(pickWording(tax.label, language), note, language) : pickWording(tax.label, language);
                    })
                    .join(" · ")
                : undefined,
              lineTotal: item.lineTotal,
            }))}
          />
        </DataTableExpandedPanel>
      )}
    >
      {preset.toolbar ? <DataTableToolbar table={table} exportName="sales" /> : null}
    </DataTable>
  );
};

export default CustomerSalesReport;
