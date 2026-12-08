import { useMemo, type ReactNode, type Ref } from "react";
import type { ColumnDef, Table } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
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
import { formatDate } from "@/lib/formats";
import { type Customer, type CustomerSaleRecord } from "@/lib/storage";
import { t, useLanguage } from "@/lib/i18n";
import { pickWording } from "@/shared/tax-engine";
import { InvoiceIcon, PencilIcon } from "@/components/ui/phosphor-icons";
import { normalizeSalePaymentMethod, SALE_PAYMENT_METHOD } from "@/components/reports/sale-payment";
import { CUSTOMER_TYPE } from "@/components/customers/customer-ui";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

const formatSaleDate = (date: string | undefined | null): string => {
  let formattedDate = "-";
  try {
    if (date) {
      formattedDate = formatDate(date);
    }
  } catch (error) {
    console.error("Error formatting date:", date, error);
  }
  return formattedDate;
};

interface CustomerSalesReportProps {
  customers: Customer[];
  sales: CustomerSaleRecord[];
  /** Sales being deleted: their rows step back until the list is read again. */
  pendingRowIds?: ReadonlySet<string>;
  onEditSale?: (sale: CustomerSaleRecord) => void;
  onSendForInvoicing?: (sale: CustomerSaleRecord) => void;
  /** The sale's rarer actions (delivery note, fiscal documents, delete), in an actions dialog. */
  /** The row's menu of rarer actions (SaleActionsMenu). */
  moreActions?: (sale: CustomerSaleRecord) => ReactNode;
  /** The table, for the page's CSV export (DataTable `instanceRef`). */
  instanceRef?: Ref<Table<CustomerSaleRecord>>;
}

const customerTypeOf = (customer: Customer | undefined) =>
  customer ? (customer.customer_type === "business" ? "business" : "individual") : "";

const CustomerSalesReport = ({
  customers,
  sales,
  pendingRowIds,
  onEditSale,
  onSendForInvoicing,
  moreActions,
  instanceRef,
}: CustomerSalesReportProps) => {
  const { formatAmount, currencyCode } = useOrganizationCurrency();
  const language = useLanguage();
  const customerLookup = useMemo(() => {
    const map = new Map<string, Customer>();
    customers.forEach((customer) => {
      map.set(customer.id, customer);
    });
    return map;
  }, [customers]);


  const canManageRows = Boolean(onEditSale || onSendForInvoicing || moreActions);

  const columns = useMemo<ColumnDef<CustomerSaleRecord>[]>(() => {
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
          search: (sale) => [sale.id, sale.customerName, sale.companyName, sale.date ? formatSaleDate(sale.date) : undefined],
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
            <DataTableDateText>{formatSaleDate(row.original.date)}</DataTableDateText>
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
          const sale = row.original;
          const customerDetails =
            typeof sale.customerId === "string"
              ? customerLookup.get(sale.customerId)
              : undefined;
          const companyName = sale.companyName || customerDetails?.company_name;
          // A company saved under its own name is not said twice.
          const business =
            customerTypeOf(customerDetails) === "business" && Boolean(companyName) && companyName !== sale.customerName;
          return (
            // One line: a business buyer's company follows the name, and is in the tooltip when cut.
            <DataTableTextStack
              className={DATA_TABLE_TRUNCATE_CLASS}
              title={business ? `${sale.customerName} · ${companyName}` : undefined}
            >
              <DataTablePrimaryText className="shrink-0">
                {sale.customerName && sale.customerName.trim().length > 0 ? sale.customerName : t("Unknown customer")}
              </DataTablePrimaryText>
              {business ? <DataTableSecondaryText>{companyName}</DataTableSecondaryText> : null}
            </DataTableTextStack>
          );
        },
        sortingFn: (a, b) =>
          (a.original.customerName?.trim() || a.original.companyName || "")
            .toLowerCase()
            .localeCompare(
              (
                b.original.customerName?.trim() ||
                b.original.companyName ||
                ""
              ).toLowerCase(),
              undefined,
              { sensitivity: "base" },
            ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Customer"),
          exportValue: (sale) =>
            sale.customerName && sale.customerName.trim().length > 0 ? sale.customerName : t("Unknown customer"),
          variant: "multiSelect",
          options: [
            { value: "", label: t("Unknown customer") },
            ...customers.map((customer) => ({
              value: customer.id.toString(),
              label: customer.full_name,
            })),
          ],
        },
      },
      {
        id: "type",
        accessorFn: (sale) =>
          customerTypeOf(typeof sale.customerId === "string" ? customerLookup.get(sale.customerId) : undefined),
        cell: ({ getValue }) => {
          const customerType = getValue<string>();
          return customerType === "" ? (
            <DataTablePlaceholder />
          ) : (
            <DataTableSecondaryText>{CUSTOMER_TYPE.label(customerType)}</DataTableSecondaryText>
          );
        },
        enableSorting: false,
        meta: { label: t("Type") },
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
        accessorFn: (sale) => sale.paymentStatus ?? "paid",
        filterFn: arrIncludesExact,
        meta: {
          label: t("Payment Status"),
          variant: "multiSelect",
          options: [
            { value: "paid", label: t("Paid") },
            { value: "partial", label: t("Partially Paid") },
            { value: "unpaid", label: t("Unpaid") },
          ],
        },
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "amount",
        accessorFn: (sale) => Number(sale.amount) || 0,
        cell: ({ row }) => {
          const sale = row.original;
          const owed = sale.paymentStatus === "unpaid" || sale.paymentStatus === "partial";
          return (
            // Only a sale that is still owed carries a badge: paid is the rule.
            <div className="flex items-center justify-end gap-2">
              {owed ? (
                <Badge tone="warning">
                  {sale.paymentStatus === "unpaid"
                    ? t("Unpaid")
                    : `${t("Outstanding")}: ${formatAmount(Math.max(0, Number(sale.amount) - Number(sale.paidAmount ?? 0)))}`}
                </Badge>
              ) : null}
              <DataTableAmountText>{formatAmount(sale.amount)}</DataTableAmountText>
            </div>
          );
        },
        sortingFn: (a, b) =>
          (Number(a.original.amount) || 0) - (Number(b.original.amount) || 0),
        meta: { label: t("Amount"), align: "right", money: true },
      },
      {
        id: "payment",
        accessorFn: (sale) =>
          normalizeSalePaymentMethod(sale.paymentMethod) || "",
        cell: ({ row }) => {
          const sale = row.original;
          const method = normalizeSalePaymentMethod(sale.paymentMethod);
          const PaymentIcon = SALE_PAYMENT_METHOD.icon(method);
          return (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              {PaymentIcon ? (
                <PaymentIcon aria-hidden className="h-4 w-4 text-muted-foreground" />
              ) : null}
              <span className="capitalize">{SALE_PAYMENT_METHOD.label(method)}</span>
            </span>
          );
        },
        sortingFn: (a, b) =>
          (normalizeSalePaymentMethod(a.original.paymentMethod) || "")
            .toLowerCase()
            .localeCompare(
              (normalizeSalePaymentMethod(b.original.paymentMethod) || "").toLowerCase(),
              undefined,
              { sensitivity: "base" },
            ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Payment Method"),
          // Short in the header, whole in the filter.
          headerLabel: t("Payment"),
          variant: "multiSelect",
          options: SALE_PAYMENT_METHOD.options(),
        },
      },
      {
        id: "notes",
        accessorFn: (sale) => sale.notes?.trim() ?? "",
        cell: ({ row }) => {
          const saleNotes = row.original.notes?.trim();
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
    currencyCode,
    canManageRows,
    customerLookup,
    customers,
    onEditSale,
    moreActions,
    onSendForInvoicing,
  ]);

  const table = useDataTable({
    data: sales,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "date", desc: true }],
      // The buyer's type and the line count are a click away, under Columns.
      columnVisibility: { paymentStatus: false, type: false, items: false },
    },
    getRowCanExpand: (row) => Boolean(row.original.items?.length),
  });

  return (
    <DataTable
      table={table}
      instanceRef={instanceRef}
      summaryLabel={t("sales")}
      emptyContent={t("No sales match your filters")}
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
                        {item.name || t("Catalog item")}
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
                      {formatAmount(item.unitPrice)}
                    </DataTableAmountText>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableAmountText>
                      {formatAmount(item.discountAmount ?? 0)}
                    </DataTableAmountText>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableAmountText>
                      {formatAmount(item.taxAmount ?? 0)}
                    </DataTableAmountText>
                    {item.taxes?.length ? (
                      <DataTableSecondaryText>
                        {item.taxes
                          .map((tax) => {
                            const note = pickWording(tax.note, language);
                            return note ? `${pickWording(tax.label, language)}: ${note}` : pickWording(tax.label, language);
                          })
                          .join(" · ")}
                      </DataTableSecondaryText>
                    ) : null}
                  </TableCell>
                  <TableCell align="right">
                    <DataTableAmountText>
                      {formatAmount(item.lineTotal)}
                    </DataTableAmountText>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </DataTableExpandedTable>
        </DataTableExpandedPanel>
      )}
    >
      <DataTableToolbar table={table} />
    </DataTable>
  );
};

export default CustomerSalesReport;
