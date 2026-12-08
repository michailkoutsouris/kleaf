import { CaretLeftIcon, CaretRightIcon } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

const DEFAULT_PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
export const DEFAULT_DATA_TABLE_PAGE_SIZE = 50;

interface DataTablePaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  pageSizeOptions?: number[];
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  className?: string;
}

function clampPage(page: number, totalPages: number) {
  return Math.min(Math.max(1, page), Math.max(1, totalPages));
}

const DataTablePagination = ({
  page,
  pageSize,
  totalItems,
  pageSizeOptions = [...DEFAULT_PAGE_SIZE_OPTIONS],
  onPageChange,
  onPageSizeChange,
  className,
}: DataTablePaginationProps) => {
  const normalizedPageSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(totalItems / normalizedPageSize));
  const currentPage = clampPage(page, totalPages);
  const rangeStart =
    totalItems === 0 ? 0 : (currentPage - 1) * normalizedPageSize + 1;
  const rangeEnd = Math.min(totalItems, currentPage * normalizedPageSize);

  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-md border-hairline border-border bg-card px-3 py-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="font-medium">
        {t("Showing")}{" "}
        <span className="font-mono tabular-nums text-foreground">
          {rangeStart}-{rangeEnd}
        </span>{" "}
        {t("of")}{" "}
        <span className="font-mono tabular-nums text-foreground">
          {totalItems}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <span className="mr-1 text-xs font-medium">{t("Rows")}</span>
          {pageSizeOptions.map((option) => (
            <Button
              key={option}
              type="button"
              variant={option === normalizedPageSize ? "secondary" : "ghost"}
              size="sm"
              className="h-8 px-2 font-mono text-xs tabular-nums"
              onClick={() => onPageSizeChange(option)}
            >
              {option}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="h-8 w-8"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage <= 1}
            aria-label={t("Previous page")}
          >
            <CaretLeftIcon className="h-4 w-4" />
          </Button>
          <span className="min-w-16 text-center font-mono text-xs tabular-nums text-foreground">
            {currentPage}/{totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="h-8 w-8"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage >= totalPages}
            aria-label={t("Next page")}
          >
            <CaretRightIcon className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};

DataTablePagination.displayName = "DataTablePagination";

export { DataTablePagination };
