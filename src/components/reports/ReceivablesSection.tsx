import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import "@/components/ui/data-table/types";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { Mail } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { getLanguage, t } from "@/lib/i18n";
import { formatMoney } from "@/shared/currency";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

type AgingRow = {
  customerPublicId: string | null;
  customerName: string;
  customerEmail: string | null;
  outstanding: number;
  current: number;
  d30: number;
  d60: number;
  d90: number;
  d90plus: number;
  oldestDays: number;
  openCount: number;
};

type Aging = {
  rows: AgingRow[];
  totals: {
    outstanding: number;
    current: number;
    d30: number;
    d60: number;
    d90: number;
    d90plus: number;
  };
};

/**
 * AR aging + payment reminders (Tier 1) on the Sales page. Unpaid/partial
 * sales bucketed by age per customer; a reminder email per customer reuses
 * the document-email transport.
 */
export function ReceivablesSection({
  currency,
  canManage,
}: {
  currency: string;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const { data } = useRpcQuery<Aging>(api.receivables.getAging, {});

  const money = (v: number) => formatMoney(v, currency);
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const totals = data?.totals;

  const sendReminder = async (row: AgingRow) => {
    if (!row.customerPublicId) return;
    setRemindingId(row.customerPublicId);
    try {
      const result = await rpcMutation<{
        skipped: boolean;
        to: string;
      }>(rpcApi.receivables.sendReminder, {
        customerId: row.customerPublicId,
        language: getLanguage(),
        clientMutationId: createClientMutationId(),
      });
      if (result.skipped) {
        toast({
          title: t("Email is not configured"),
          description: t(
            "Add a RESEND_API_KEY secret to enable sending. The document was not emailed.",
          ),
          variant: "destructive",
        });
      } else {
        toast({ title: t("Reminder sent"), description: result.to });
      }
    } catch (error) {
      toast({
        title: t("Couldn't send the reminder"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setRemindingId(null);
    }
  };

  // No search and no filters on this table, so no DataTableToolbar; headers
  // stay plain (none were sortable before the kit migration either).
  const columns: ColumnDef<AgingRow>[] = [
    {
      id: "customer",
      accessorKey: "customerName",
      header: () => t("Customer"),
      cell: ({ row }) => (
        <>
          <DataTablePrimaryText>
            {row.original.customerName}
          </DataTablePrimaryText>
          <DataTableSecondaryText>
            {row.original.openCount} {t("open")} · {t("oldest")}{" "}
            {row.original.oldestDays}
            {t("d")}
          </DataTableSecondaryText>
        </>
      ),
      enableSorting: false,
      enableHiding: false,
      meta: { label: t("Customer") },
    },
    {
      id: "current",
      accessorKey: "current",
      header: () => <div className="text-right">{t("Current")}</div>,
      cell: ({ row }) => (
        <div className="text-right tabular-nums">
          {row.original.current ? money(row.original.current) : "—"}
        </div>
      ),
      enableSorting: false,
      meta: { label: t("Current") },
    },
    {
      id: "d30",
      accessorKey: "d30",
      header: () => <div className="text-right">31–60</div>,
      cell: ({ row }) => (
        <div className="text-right tabular-nums">
          {row.original.d30 ? money(row.original.d30) : "—"}
        </div>
      ),
      enableSorting: false,
      meta: { label: "31–60" },
    },
    {
      id: "d60",
      accessorKey: "d60",
      header: () => <div className="text-right">61–90</div>,
      cell: ({ row }) => (
        <div className="text-right tabular-nums">
          {row.original.d60 ? money(row.original.d60) : "—"}
        </div>
      ),
      enableSorting: false,
      meta: { label: "61–90" },
    },
    {
      id: "d90",
      accessorFn: (row) => row.d90 + row.d90plus,
      header: () => <div className="text-right">90+</div>,
      cell: ({ row }) => (
        <div className="text-right tabular-nums">
          {row.original.d90 + row.original.d90plus > 0 ? (
            <span className="text-destructive">
              {money(row.original.d90 + row.original.d90plus)}
            </span>
          ) : (
            "—"
          )}
        </div>
      ),
      enableSorting: false,
      meta: { label: "90+" },
    },
    {
      id: "outstanding",
      accessorKey: "outstanding",
      header: () => <div className="text-right">{t("Outstanding")}</div>,
      cell: ({ row }) => (
        <div className="text-right">
          <DataTableAmountText>
            {money(row.original.outstanding)}
          </DataTableAmountText>
        </div>
      ),
      enableSorting: false,
      meta: { label: t("Outstanding") },
    },
    ...(canManage
      ? [
          {
            id: "actions",
            header: () => <span className="sr-only">{t("Actions")}</span>,
            cell: ({ row }) => (
              <div className="flex items-center justify-end gap-1">
                <DataTableIconActionButton
                  aria-label={t("Send reminder")}
                  title={
                    row.original.customerEmail
                      ? t("Send reminder")
                      : t("Customer has no email on file")
                  }
                  disabled={
                    !row.original.customerPublicId ||
                    !row.original.customerEmail ||
                    remindingId === row.original.customerPublicId
                  }
                  onClick={() => void sendReminder(row.original)}
                >
                  <Mail className="h-4 w-4" />
                </DataTableIconActionButton>
              </div>
            ),
            enableSorting: false,
            enableHiding: false,
          } satisfies ColumnDef<AgingRow>,
        ]
      : []),
  ];

  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (row) => row.customerPublicId ?? row.customerName,
    initialState: {
      // Server order preserved (the table was never client-sorted).
      sorting: [],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  if (rows.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Receivables")}</CardTitle>
        <CardDescription>
          {t("Outstanding")}:{" "}
          <span className="font-semibold text-foreground">
            {money(totals?.outstanding ?? 0)}
          </span>
          {totals && totals.d90plus > 0 ? (
            <>
              {" · "}
              <span className="text-destructive">
                {money(totals.d90plus)} {t("over 90 days")}
              </span>
            </>
          ) : null}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable table={table} summaryLabel={t("customers")} />
        {rows.some((r) => !r.customerEmail) ? (
          <p className="mt-2 text-xs text-muted-foreground">
            <Badge variant="outline" className="mr-1">
              {t("Tip")}
            </Badge>
            {t("Add an email to a customer to enable reminders.")}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
