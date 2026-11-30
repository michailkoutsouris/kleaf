import { useMemo } from "react";
import {
  getCoreRowModel,
  getExpandedRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import {
  DataTableExpandButton,
  DataTableExpandedPanel,
  DataTableExpandedTable,
  DataTableExpandedTableHead,
  DataTableExpandedTableHeader,
} from "@/components/ui/data-table/data-table-expansion";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Badge } from "@/components/ui/badge";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePrimaryText,
  DataTablePlaceholder,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/formats";
import { type Customer, type CustomerSaleRecord } from "@/lib/storage";
import { t, useLanguage } from "@/lib/i18n";
import { pickWording } from "@/shared/tax-engine";
import {
  Invoice,
  MoreHorizontal,
  Pencil,
  Banknote,
  CreditCard,
  Landmark,
  Wallet,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

const normalizeCustomerSalePaymentMethod = (
  paymentMethod: string | undefined,
): string | undefined => {
  if (paymentMethod === "bank_transfer") {
    return "transfer";
  }

  return paymentMethod;
};

const getCustomerSalePaymentMethodLabel = (
  paymentMethod: string | undefined,
): string | undefined => {
  switch (normalizeCustomerSalePaymentMethod(paymentMethod)) {
    case "cash":
      return t("Cash");
    case "card":
      return t("Card");
    case "transfer":
      return t("Bank Transfer");
    case "other":
      return t("Other");
    default:
      return paymentMethod;
  }
};

const getCustomerSalePaymentMethodIcon = (
  paymentMethod: string | undefined,
): LucideIcon | null => {
  switch (normalizeCustomerSalePaymentMethod(paymentMethod)) {
    case "cash":
      return Banknote;
    case "card":
      return CreditCard;
    case "transfer":
      return Landmark;
    case "other":
      return Wallet;
    default:
      return null;
  }
};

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
  onMoreActions?: (sale: CustomerSaleRecord) => void;
}

const customerTypeOf = (customer: Customer | undefined) =>
  customer ? (customer.customer_type === "business" ? "business" : "individual") : "unknown";

const CustomerSalesReport = ({
  customers,
  sales,
  pendingRowIds,
  onEditSale,
  onSendForInvoicing,
  onMoreActions,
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

  // The pre-kit table defaulted to newest-first by date whenever no header
  // sort was active; pre-sorting the data preserves that default (and the
  // fallback order when a header sort is cycled back off).
  const data = useMemo(
    () =>
      [...sales]
        .filter((sale) => Boolean(sale))
        .sort((a, b) => {
          const aDate = a.date ? new Date(a.date).getTime() : 0;
          const bDate = b.date ? new Date(b.date).getTime() : 0;
          return bDate - aDate;
        }),
    [sales],
  );

  const canManageRows = Boolean(onEditSale || onSendForInvoicing || onMoreActions);

  const columns = useMemo<ColumnDef<CustomerSaleRecord>[]>(() => {
    const defs: ColumnDef<CustomerSaleRecord>[] = [
      {
        id: "expand",
        header: () => <span className="sr-only">{t("Sale items")}</span>,
        cell: ({ row }) =>
          row.getCanExpand() ? (
            <DataTableExpandButton
              expanded={row.getIsExpanded()}
              showLabel={t("Show details")}
              hideLabel={t("Hide details")}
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
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Sale ID")} />
        ),
        cell: ({ row }) => (
          <DataTableCodeText>{row.original.id}</DataTableCodeText>
        ),
        sortingFn: (a, b) =>
          a.original.id
            .toLowerCase()
            .localeCompare(b.original.id.toLowerCase(), undefined, {
              sensitivity: "base",
            }),
        // The toolbar's text filter replicates the previous multi-field
        // search: sale id, customer, company, amount and dd/MM/yyyy date.
        filterFn: (row, _columnId, value) => {
          const searchTerm = String(value ?? "");
          if (searchTerm === "") return true;
          const sale = row.original;
          const searchLower = searchTerm.toLowerCase();
          let dateMatch = false;
          try {
            if (sale.date) {
              const formattedDate = formatDate(sale.date);
              dateMatch = formattedDate.includes(searchTerm);
            }
          } catch {
            dateMatch = false;
          }
          return (
            sale.id.toLowerCase().includes(searchLower) ||
            sale.customerName?.toLowerCase().includes(searchLower) ||
            sale.companyName?.toLowerCase().includes(searchLower) ||
            sale.amount?.toString().includes(searchTerm) ||
            dateMatch
          );
        },
        meta: {
          label: t("Sale ID"),
          variant: "text",
          placeholder: t(
            "Search sales (customer, company, amount, date, etc.)",
          ),
        },
        enableHiding: false,
      },
      {
        id: "date",
        accessorKey: "date",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Date")} />
        ),
        cell: ({ row }) => (
          <DataTableDateText>
            {formatSaleDate(row.original.date)}
          </DataTableDateText>
        ),
        sortingFn: (a, b) =>
          (a.original.date ? new Date(a.original.date).getTime() : 0) -
          (b.original.date ? new Date(b.original.date).getTime() : 0),
        meta: { label: t("Date") },
      },
      {
        id: "customer",
        accessorFn: (sale) => sale.customerId?.toString() ?? "unknown",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Customer")} />
        ),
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
            <div className="flex max-w-[280px] items-baseline gap-1.5" title={business ? `${sale.customerName} · ${companyName}` : undefined}>
              <DataTablePrimaryText className="shrink-0">
                {sale.customerName && sale.customerName.trim().length > 0 ? sale.customerName : t("Unknown customer")}
              </DataTablePrimaryText>
              {business ? <DataTableSecondaryText className="truncate">{companyName}</DataTableSecondaryText> : null}
            </div>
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
          variant: "multiSelect",
          options: [
            { value: "unknown", label: t("Unknown customer") },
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
        header: () => t("Type"),
        cell: ({ getValue }) => {
          const customerType = getValue<string>();
          return customerType === "unknown" ? (
            <DataTablePlaceholder />
          ) : (
            <DataTableSecondaryText>{customerType === "business" ? t("Business") : t("Individual")}</DataTableSecondaryText>
          );
        },
        enableSorting: false,
        meta: { label: t("Type") },
      },
      {
        id: "items",
        accessorFn: (sale) => sale.items?.length ?? 0,
        header: () => t("Items"),
        cell: ({ row }) => {
          const sale = row.original;
          return (
            <DataTableNumericText>
              {sale.items?.length ?? 0}
            </DataTableNumericText>
          );
        },
        enableSorting: false,
        meta: { label: t("Items") },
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
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Amount")} />
          </div>
        ),
        cell: ({ row }) => {
          const sale = row.original;
          const owed = sale.paymentStatus === "unpaid" || sale.paymentStatus === "partial";
          return (
            // Only a sale that is still owed carries a badge: paid is the rule.
            <div className="flex items-center justify-end gap-2">
              {owed ? (
                <Badge variant="warning">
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
        meta: { label: t("Amount") },
      },
      {
        id: "payment",
        accessorFn: (sale) =>
          normalizeCustomerSalePaymentMethod(sale.paymentMethod) || "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Payment")} />
        ),
        cell: ({ row }) => {
          const sale = row.original;
          const paymentLabel = getCustomerSalePaymentMethodLabel(
            sale.paymentMethod,
          );
          const PaymentIcon = getCustomerSalePaymentMethodIcon(
            sale.paymentMethod,
          );
          return (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              {PaymentIcon ? (
                <PaymentIcon aria-hidden className="h-4 w-4 text-muted-foreground" />
              ) : null}
              <span className="capitalize">{paymentLabel}</span>
            </span>
          );
        },
        sortingFn: (a, b) =>
          (normalizeCustomerSalePaymentMethod(a.original.paymentMethod) || "")
            .toLowerCase()
            .localeCompare(
              (
                normalizeCustomerSalePaymentMethod(b.original.paymentMethod) ||
                ""
              ).toLowerCase(),
              undefined,
              { sensitivity: "base" },
            ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Payment Method"),
          variant: "multiSelect",
          options: [
            { value: "cash", label: t("Cash") },
            { value: "card", label: t("Card") },
            { value: "transfer", label: t("Bank Transfer") },
            { value: "other", label: t("Other") },
          ],
        },
      },
      {
        id: "notes",
        accessorFn: (sale) => sale.notes?.trim() ?? "",
        header: () => t("Notes"),
        cell: ({ row }) => {
          const saleNotes = row.original.notes?.trim();
          return saleNotes ? (
            <DataTableSecondaryText className="max-w-[220px] truncate" title={saleNotes}>
              {saleNotes}
            </DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder />
          );
        },
        enableSorting: false,
        meta: { label: t("Notes") },
      },
    ];

    if (canManageRows) {
      defs.push({
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const sale = row.original;
          return (
            <DataTableRowActions>
              {onSendForInvoicing ? (
                <DataTableIconActionButton
                  tone="accent"
                  onClick={() => onSendForInvoicing(sale)}
                  aria-label={t("Send for invoicing")}
                >
                  <Invoice />
                </DataTableIconActionButton>
              ) : null}
              {onEditSale ? (
                <DataTableIconActionButton
                  onClick={() => onEditSale(sale)}
                  aria-label={t("Edit sale")}
                >
                  <Pencil />
                </DataTableIconActionButton>
              ) : null}
              {onMoreActions ? (
                <DataTableIconActionButton
                  onClick={() => onMoreActions(sale)}
                  aria-label={t("More actions")}
                >
                  <MoreHorizontal />
                </DataTableIconActionButton>
              ) : null}
            </DataTableRowActions>
          );
        },
        size: 116,
        enableSorting: false,
        enableHiding: false,
      });
    }

    return defs;
  }, [
    currencyCode,
    canManageRows,
    customerLookup,
    customers,
    onEditSale,
    onMoreActions,
    onSendForInvoicing,
  ]);

  const table = useReactTable({
    data,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      // The pre-kit default sort (date desc) lives in the pre-sorted data;
      // no header sort is active initially, matching the old UI.
      sorting: [],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // The buyer's type and the line count are a click away, under Columns.
      columnVisibility: { paymentStatus: false, type: false, items: false },
      columnPinning: { right: ["actions"] },
    },
    getRowCanExpand: (row) => Boolean(row.original.items?.length),
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  return (
    <DataTable
      table={table}
      wide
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
              <DataTableExpandedTableHead className="text-center">
                {t("Quantity")}
              </DataTableExpandedTableHead>
              <DataTableExpandedTableHead className="text-right">
                {t("Unit price")}
              </DataTableExpandedTableHead>
              <DataTableExpandedTableHead className="text-right">
                {t("Discount")}
              </DataTableExpandedTableHead>
              <DataTableExpandedTableHead className="text-right">
                {t("Tax")}
              </DataTableExpandedTableHead>
              <DataTableExpandedTableHead className="text-right">
                {t("Line total")}
              </DataTableExpandedTableHead>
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
                  <TableCell className="text-center">
                    <DataTableNumericText>
                      {item.quantity}
                      {item.unitLabel ? ` ${item.unitLabel}` : ""}
                    </DataTableNumericText>
                  </TableCell>
                  <TableCell className="text-right">
                    <DataTableAmountText>
                      {formatAmount(item.unitPrice)}
                    </DataTableAmountText>
                  </TableCell>
                  <TableCell className="text-right">
                    <DataTableAmountText>
                      {formatAmount(item.discountAmount ?? 0)}
                    </DataTableAmountText>
                  </TableCell>
                  <TableCell className="text-right">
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
                  <TableCell className="text-right">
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
