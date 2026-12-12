import type { ReactNode } from "react";

import { IconActionButton } from "@/components/ui/icon-action-button";
import { TrashIcon } from "@/components/ui/phosphor-icons";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/lib/i18n";

export interface SubListColumn<R> {
  header: ReactNode;
  align?: "right";
  /** The column head's width. */
  className?: string;
  cell: (row: R) => ReactNode;
}

interface SubListEditorProps<R> {
  /** The picker that adds a row. */
  picker: ReactNode;
  rows: R[];
  rowKey: (row: R) => string;
  columns: SubListColumn<R>[];
  /** Shown instead of the table when there are no rows. */
  empty: ReactNode;
  removeLabel: string;
  holdLabel: string;
  onRemove: (row: R) => void;
  busy: boolean;
  loading: boolean;
  /** The list could not be read and there is nothing to show. */
  failed: boolean;
  onRetry: () => void;
  /** Under the table (a cost summary). */
  children?: ReactNode;
}

/** The look of a useSubList list (`hooks/use-sub-list.ts`): the picker, the rows with a hold-to-remove button each, or the empty state. */
export function SubListEditor<R>({
  picker,
  rows,
  rowKey,
  columns,
  empty,
  removeLabel,
  holdLabel,
  onRemove,
  busy,
  loading,
  failed,
  onRetry,
  children,
}: SubListEditorProps<R>) {
  if (failed) return <ErrorState onRetry={onRetry} />;
  if (loading) return <LinesSkeleton controls count={2} />;
  return (
    // The fields here save on their own: a handled Enter tells the dialog's keys to leave Save alone.
    <div
      className="space-y-4"
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
      }}
    >
      {picker}
      {rows.length === 0 ? (
        empty
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((column, index) => (
                  <TableHead key={index} align={column.align} className={column.className}>
                    {column.header}
                  </TableHead>
                ))}
                <TableHead className="w-10">
                  <span className="sr-only">{t("Actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={rowKey(row)}>
                  {columns.map((column, index) => (
                    <TableCell key={index} align={column.align}>
                      {column.cell(row)}
                    </TableCell>
                  ))}
                  <TableCell>
                    <IconActionButton
                      type="button"
                      tone="danger"
                      holdToConfirm
                      holdLabel={holdLabel}
                      onClick={() => onRemove(row)}
                      disabled={busy}
                      aria-label={removeLabel}
                    >
                      <TrashIcon />
                    </IconActionButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {children}
        </>
      )}
    </div>
  );
}
