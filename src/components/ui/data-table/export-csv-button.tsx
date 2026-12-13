import type { Table } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { DownloadIcon } from "@/components/ui/phosphor-icons";
import { useBusiness } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";

import { downloadTableCsv } from "./table-csv";

/** The toolbar's CSV export of its table (DataTableToolbar `exportName`): what the table shows, every page. */
export function ExportCsvButton<TData>({ table, name, include }: { table: Table<TData>; name: string; include?: (row: TData) => boolean }) {
  const { currencyCode, timeZone } = useBusiness();
  return (
    <Button variant="ghost" onClick={() => downloadTableCsv(table, name, { include, currencyCode, timeZone })}>
      <DownloadIcon />
      {t("Export CSV")}
    </Button>
  );
}
