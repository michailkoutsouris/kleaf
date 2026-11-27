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
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/formats";
import { type Customer, type CustomerSaleRecord } from "@/lib/storage";
import { t, useLanguage } from "@/lib/i18n";
import { pickWording } from "@/shared/tax-engine";
import {
  Building2,
  Invoice,
  Truck,
  User,
  ClipboardList,
  Pencil,
  Trash2,
  ShoppingCart,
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
  loading?: boolean;
  onEditSale?: (sale: CustomerSaleRecord) => void;
  onDeleteSale?: (sale: CustomerSaleRecord, customerName: string) => void;
  onSendForInvoicing?: (sale: CustomerSaleRecord) => void;
  onIssueDeliveryNote?: (sale: CustomerSaleRecord) => void;
  onFiscalDocuments?: (sale: CustomerSaleRecord) => void;
}

const CustomerSalesReport = ({
  customers,
  sales,
  loading = false,
  onEditSale,
  onDeleteSale,
  onSendForInvoicing,
  onIssueDeliveryNote,
  onFiscalDocuments,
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

  const canManageRows = Boolean(
    onEditSale || onDeleteSale || onSendForInvoicing || onIssueDeliveryNote || onFiscalDocuments,
  );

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
          const customerType = customerDetails
            ? customerDetails.customer_type === "business"
              ? "business"
              : "individual"
            : "unknown";
          const companyName = sale.companyName || customerDetails?.company_name;
          const customerDisplayName =
            sale.customerName && sale.customerName.trim().length > 0
              ? sale.customerName
              : t("Unknown customer");
          const saleNotes = sale.notes?.trim();
          return (
            <div className="max-w-[280px]">
              <DataTableTextStack>
                <DataTablePrimaryText>
                  {customerDisplayName}
                </DataTablePrimaryText>
                {customerType === "business" && companyName ? (
                  <DataTableSecondaryText>{companyName}</DataTableSecondaryText>
                ) : null}
                {saleNotes ? (
                  <DataTableSecondaryText className="overflow-visible whitespace-pre-wrap break-words text-foreground/72">
                    {saleNotes}
                  </DataTableSecondaryText>
                ) : null}
              </DataTableTextStack>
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
        accessorFn: (sale) => {
          const customerDetails =
            typeof sale.customerId === "string"
              ? customerLookup.get(sale.customerId)
              : undefined;
          return customerDetails
            ? customerDetails.customer_type === "business"
              ? "business"
              : "individual"
            : "unknown";
        },
        header: () => t("Type"),
        cell: ({ row }) => {
          const sale = row.original;
          const customerDetails =
            typeof sale.customerId === "string"
              ? customerLookup.get(sale.customerId)
              : undefined;
          const customerType = customerDetails
            ? customerDetails.customer_type === "business"
              ? "business"
              : "individual"
            : "unknown";
          return customerType === "business" ? (
            <div className="flex items-center gap-1 text-sm">
              <Building2 className="h-4 w-4" />
              {t("Business")}
            </div>
          ) : customerType === "individual" ? (
            <div className="flex items-center gap-1 text-sm">
              <User className="h-4 w-4" />
              {t("Individual")}
            </div>
          ) : (
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              <User className="h-4 w-4" />
              {t("Unknown customer")}
            </div>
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
        id: "amount",
        accessorFn: (sale) => Number(sale.amount) || 0,
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Amount")} />
          </div>
        ),
        cell: ({ row }) => {
          const sale = row.original;
          return (
            <div className="text-right">
              <DataTableAmountText>
                {formatAmount(sale.amount)}
              </DataTableAmountText>
              {sale.paymentStatus === "unpaid" ||
              sale.paymentStatus === "partial" ? (
                <div className="mt-0.5 text-xs font-medium text-[hsl(var(--warning-foreground))]">
                  {sale.paymentStatus === "unpaid"
                    ? t("Unpaid")
                    : `${t("Outstanding")}: ${formatAmount(Math.max(0, Number(sale.amount) - Number(sale.paidAmount ?? 0)))}`}
                </div>
              ) : null}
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
            <span className="inline-flex items-center gap-1.5">
              {PaymentIcon ? (
                <PaymentIcon className="h-4 w-4 text-muted-foreground" />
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
    ];

    if (canManageRows) {
      defs.push({
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const sale = row.original;
          const customerDisplayName =
            sale.customerName && sale.customerName.trim().length > 0
              ? sale.customerName
              : t("Unknown customer");
          return (
            <div className="flex items-center justify-end gap-1">
              {onSendForInvoicing ? (
                <DataTableIconActionButton
                  tone="accent"
                  onClick={() => onSendForInvoicing(sale)}
                  aria-label={t("Send for invoicing")}
                >
                  <Invoice className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              {onIssueDeliveryNote ? (
                <DataTableIconActionButton
                  onClick={() => onIssueDeliveryNote(sale)}
                  aria-label={t("Issue delivery note")}
                  title={t("Issue delivery note")}
                >
                  <Truck className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              {onFiscalDocuments ? (
                <DataTableIconActionButton
                  onClick={() => onFiscalDocuments(sale)}
                  aria-label={t("Recorded fiscal documents")}
                  title={t("Recorded fiscal documents")}
                >
                  <ClipboardList className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              {onEditSale ? (
                <DataTableIconActionButton
                  onClick={() => onEditSale(sale)}
                  aria-label={t("Edit sale")}
                >
                  <Pencil className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              {onDeleteSale ? (
                <DataTableIconActionButton
                  tone="danger"
                  onClick={() => onDeleteSale(sale, customerDisplayName)}
                  aria-label={t("Delete sale")}
                >
                  <Trash2 className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
            </div>
          );
        },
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
    onDeleteSale,
    onEditSale,
    onIssueDeliveryNote,
    onFiscalDocuments,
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

  if (loading) {
    return (
      <div className="select-none py-8 text-center text-sm text-muted-foreground">
        {t("Loading sales...")}
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <DataTableZeroState
        icon={<ShoppingCart className="h-12 w-12 opacity-50" />}
        title={t("No sales match your filters")}
        description={t(
          "Try adjusting your search or filters to find what you need.",
        )}
      />
    );
  }

  return (
    <DataTable
      table={table}
      summaryLabel={t("sales")}
      emptyContent={t("No sales match your filters")}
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
