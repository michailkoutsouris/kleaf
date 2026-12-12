import { useCallback, useMemo, type ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { relatedListPreset } from "@/components/ui/data-table/related";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import {
  DataTableExpandButton,
  DataTableExpandedPanel,
  DataTableExpandedTable,
  DataTableExpandedTableHead,
  DataTableExpandedTableHeader,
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
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { formatDate, formatMoney, useDisplayMemo } from "@/lib/formats";
import type { Customer } from "@/features/customers/customers-storage";
import type { CustomerSaleRecord } from "./sales-storage";
import { recordNote } from "@/lib/record-source";
import { labelValue, t, useLanguage } from "@/lib/i18n";
import { pickWording } from "@/shared/tax-engine";
import { InvoiceIcon, PencilIcon } from "@/components/ui/phosphor-icons";
import { PAYMENT_METHOD, PAYMENT_STATUS } from "@/lib/payment-vocabularies";
import { CUSTOMER_TYPE } from "@/features/customers/customer-ui";
import { owed } from "@/shared/balances";
import { customerDisplayName } from "@/shared/customer-name";
import { DEFAULT_SALE_PAYMENT_STATUS } from "@/shared/vocabularies";
import { customerOrWalkIn, walkInLabel } from "@/features/customers/customer-ui";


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
const money = (sale: CustomerSaleRecord, amount: number | null | undefined) => formatMoney(amount, sale.currency);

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
          placeholder: t(
            "Search sales (customer, company, amount, date, etc.)",
          ),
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
              {sale.items?.length ?? 0}
            </DataTableNumericText>
          );
        },
        enableSorting: false,
        meta: { label: t("Items"), align: "right" },
      },
      {
        // Filter-only (hidden through initialState.columnVisibility): what is still owed on the sale.
        id: "paymentStatus",
        accessorFn: (sale) => sale.paymentStatus ?? DEFAULT_SALE_PAYMENT_STATUS,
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
          const open = sale.paymentStatus === "unpaid" || sale.paymentStatus === "partial";
          return (
            // Only a sale that is still owed carries a badge: paid is the rule.
            <div className="flex items-center justify-end gap-2">
              {open ? (
                <Badge tone="warning">
                  {sale.paymentStatus === "unpaid"
                    ? t("Unpaid")
                    : labelValue(t("Outstanding"), money(sale, owed(sale.amount, sale.paidAmount ?? null, sale.paymentStatus ?? DEFAULT_SALE_PAYMENT_STATUS)))}
                </Badge>
              ) : null}
              <DataTableAmountText>{money(sale, sale.amount)}</DataTableAmountText>
            </div>
          );
        },
        sortingFn: (a, b) =>
          (a.original.amount || 0) - (b.original.amount || 0),
        meta: { label: t("Amount"), align: "right", money: true },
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
                <IconActionButton onClick={() => onEditSale(sale)} aria-label={t("Edit sale")}>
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
          <DataTableExpandedTable>
            <DataTableExpandedTableHeader>
              <DataTableExpandedTableHead>
                {t("Product")}
              </DataTableExpandedTableHead>
              <DataTableExpandedTableHead align="right">{t("Quantity")}</DataTableExpandedTableHead>
              <DataTableExpandedTableHead align="right">{t("Unit price")}</DataTableExpandedTableHead>
              <DataTableExpandedTableHead align="right">{t("Discount")}</DataTableExpandedTableHead>
              <DataTableExpandedTableHead align="right">{t("Tax")}</DataTableExpandedTableHead>
              <DataTableExpandedTableHead align="right">{t("Line total")}</DataTableExpandedTableHead>
            </DataTableExpandedTableHeader>
            <TableBody>
              {(sale.items ?? []).map((item, index) => (
                <TableRow key={item.id ?? `${item.catalogItemId}-${index}`}>
                  <TableCell>
                    <div className="min-w-48">
                      <DataTablePrimaryText>
                        {item.name || item.notes || (sale.sourceType === "repair_order" ? t("Repair work") : t("Item"))}
                      </DataTablePrimaryText>
                      <DataTableSecondaryText>
                        {item.catalogItemId}
                      </DataTableSecondaryText>
                    </div>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableNumericText>
                      {item.quantity}
                      {item.unitLabel ? ` ${item.unitLabel}` : ""}
                    </DataTableNumericText>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableAmountText>
                      {money(sale, item.unitPrice)}
                    </DataTableAmountText>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableAmountText>
                      {money(sale, item.discountAmount ?? 0)}
                    </DataTableAmountText>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableAmountText>
                      {money(sale, item.taxAmount ?? 0)}
                    </DataTableAmountText>
                    {item.taxes?.length ? (
                      <DataTableSecondaryText>
                        {item.taxes
                          .map((tax) => {
                            const note = pickWording(tax.note, language);
                            return note ? labelValue(pickWording(tax.label, language), note, language) : pickWording(tax.label, language);
                          })
                          .join(" · ")}
                      </DataTableSecondaryText>
                    ) : null}
                  </TableCell>
                  <TableCell align="right">
                    <DataTableAmountText>
                      {money(sale, item.lineTotal)}
                    </DataTableAmountText>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </DataTableExpandedTable>
        </DataTableExpandedPanel>
      )}
    >
      {preset.toolbar ? <DataTableToolbar table={table} exportName="sales" /> : null}
    </DataTable>
  );
};

export default CustomerSalesReport;
