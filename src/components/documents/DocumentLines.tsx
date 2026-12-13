import type { ReactNode } from "react";

import { DataTableExpandedTable, DataTableExpandedTableHead, DataTableExpandedTableHeader } from "@/components/ui/data-table/data-table-expansion";
import { DataTablePrimaryText, DataTableSecondaryText } from "@/components/ui/data-table-content";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { formatQuantity } from "@/lib/unit-options";
import { FIELD_LABELS } from "@/shared/field-labels";

/** One line of a document's read-only line list, named by lineName (src/shared/document-wording.ts). */
export interface DocumentLineRow {
  key: string;
  name: string;
  /** Under the name: the item's code, the taxes on the line. */
  detail?: ReactNode;
  quantity: number;
  unit?: string | null;
  unitPrice: number;
  discountAmount?: number | null;
  taxAmount?: number | null;
  /** Under the tax amount: what the taxes are. */
  taxDetail?: ReactNode;
  lineTotal: number;
  /** A purchase order line's quantity received so far. */
  received?: number | null;
}

/**
 * THE read-only line list of a document (a quote, a sale, a purchase order or
 * expense), in its detail dialog or, `expanded`, inside a table's
 * DataTableExpandedPanel. `columns` adds the discount and tax columns, or a
 * purchase order's received and remaining quantities; `cost` names the price
 * the unit cost.
 */
export function DocumentLines({
  lines,
  money,
  columns = {},
  cost = false,
  expanded = false,
}: {
  lines: readonly DocumentLineRow[];
  money: (value: number) => string;
  columns?: { discount?: boolean; tax?: boolean; received?: boolean };
  cost?: boolean;
  expanded?: boolean;
}) {
  const Frame = expanded ? DataTableExpandedTable : Table;
  const Head = expanded ? DataTableExpandedTableHead : TableHead;
  const heads = (
    <>
      <Head>{t("Item")}</Head>
      <Head align="right">{columns.received ? t("Ordered") : t("Quantity")}</Head>
      {columns.received ? <Head align="right">{t("Received")}</Head> : null}
      {columns.received ? <Head align="right">{t("Remaining")}</Head> : null}
      <Head align="right">{cost ? t(FIELD_LABELS.unitCost) : t("Unit price")}</Head>
      {columns.discount ? <Head align="right">{t("Discount")}</Head> : null}
      {columns.tax ? <Head align="right">{t("Tax")}</Head> : null}
      <Head align="right">{t("Line total")}</Head>
    </>
  );
  return (
    <Frame>
      {expanded ? (
        <DataTableExpandedTableHeader>{heads}</DataTableExpandedTableHeader>
      ) : (
        <TableHeader>
          <TableRow>{heads}</TableRow>
        </TableHeader>
      )}
      <TableBody>
        {lines.map((line) => (
          <TableRow key={line.key}>
            <TableCell>
              <DataTablePrimaryText>{line.name}</DataTablePrimaryText>
              {line.detail ? <DataTableSecondaryText>{line.detail}</DataTableSecondaryText> : null}
            </TableCell>
            <TableCell numeric>
              {line.unit ? formatQuantity(line.quantity, line.unit) : formatNumber(line.quantity)}
            </TableCell>
            {columns.received ? <TableCell numeric>{formatNumber(line.received ?? 0)}</TableCell> : null}
            {columns.received ? <TableCell numeric>{formatNumber(Math.max(0, line.quantity - (line.received ?? 0)))}</TableCell> : null}
            <TableCell numeric>{money(line.unitPrice)}</TableCell>
            {columns.discount ? <TableCell numeric>{line.discountAmount ? `−${money(line.discountAmount)}` : "—"}</TableCell> : null}
            {columns.tax ? (
              <TableCell numeric>
                {money(line.taxAmount ?? 0)}
                {line.taxDetail ? <DataTableSecondaryText>{line.taxDetail}</DataTableSecondaryText> : null}
              </TableCell>
            ) : null}
            <TableCell numeric className="font-medium">{money(line.lineTotal)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Frame>
  );
}
