import { Button } from "@/components/ui/button";
import { DownloadIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";

import type { TableCsv } from "./table-csv";

/** A page action that saves its list table as CSV (useTableCsv); off while the table is not on screen. */
export function ExportCsvButton({ csv }: { csv: Pick<TableCsv, "ready" | "download"> }) {
  return (
    <Button variant="ghost" onClick={csv.download} disabled={!csv.ready}>
      <DownloadIcon />
      {t("Export CSV")}
    </Button>
  );
}
