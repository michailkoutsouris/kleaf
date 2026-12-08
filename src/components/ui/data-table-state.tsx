import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { WarningCircleIcon, ArrowClockwiseIcon } from "@/components/ui/phosphor-icons";
import { EmptyState } from "@/components/ui/state";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* ── List-table state surfaces ─────────────────────────────────────────
   A list is in one of five states, each with one home:

   • loading: `DataTable loading` (skeleton rows under the real header), or
     `PageSkeleton` while the whole page loads;
   • error: `DataTable error` + `onRetry`, drawn by DataTableErrorState;
   • empty (the dataset has no records): DataTableZeroState, with the
     action that adds the first one;
   • no match (filters hide every record): DataTable's `emptyContent`;
   • ready.

   DataTableZeroState replaces the WHOLE table when the dataset itself is
   empty ("no locations yet"): there are no columns worth showing. */

interface DataTableZeroStateProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}

const DataTableZeroState = ({
  icon,
  title,
  description,
  action,
}: DataTableZeroStateProps) => {
  return (
    <Card>
      <CardContent className="py-10">
        <EmptyState icon={icon} title={title} description={description} action={action} />
      </CardContent>
    </Card>
  );
};

/** A list that could not be loaded: what happened and a way to try again. */
const DataTableErrorState = ({
  message,
  onRetry,
  className,
}: {
  message?: ReactNode;
  onRetry?: () => void;
  className?: string;
}) => (
  <EmptyState
    role="alert"
    density="compact"
    className={cn("py-8", className)}
    icon={<WarningCircleIcon className="text-destructive" />}
    title={t("Unable to load data. Please try again.")}
    description={message}
    action={
      onRetry ? (
        <Button variant="outline" onClick={onRetry}>
          <ArrowClockwiseIcon />
          {t("Try again")}
        </Button>
      ) : undefined
    }
  />
);

export { DataTableErrorState, DataTableZeroState };
