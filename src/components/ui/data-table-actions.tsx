import * as React from "react";
import type { MouseEventHandler, ReactNode } from "react";

import { Button, type ButtonProps } from "@/components/ui/button";
import { TableCell, TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";

interface DataTableActionsHeadProps {
  label?: ReactNode;
  className?: string;
}

interface DataTableActionsCellProps {
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  stopRowClick?: boolean;
}

interface DataTableIconActionButtonProps
  extends Omit<ButtonProps, "size" | "variant"> {
  /** Row actions take no accent colour; only a removing action turns red under the pointer. */
  tone?: "default" | "danger";
}

const ACTION_TONE_CLASSES: Record<
  NonNullable<DataTableIconActionButtonProps["tone"]>,
  string
> = {
  // Row actions rest quiet and take their colour under the pointer or on focus,
  // so a table of them does not shout. (Utilities, so they win over the ghost
  // button's own text colour.)
  default: "text-muted-foreground hover:text-foreground focus-visible:text-foreground",
  danger:
    "text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:text-destructive",
};

const DataTableActionsHead = ({ className }: DataTableActionsHeadProps) => {
  return (
    <TableHead
      // Pinned like its body cell (data-dt-pinned hands the frosted-glass
      // treatment to the shared kit CSS) so on horizontal scroll the header
      // actions cell stays put, matching the body column.
      data-dt-pinned="right"
      className={cn(
        "sticky right-0 z-[1] w-[1%] whitespace-nowrap text-right",
        className,
      )}
    />
  );
};

const DataTableIconActionButton = React.forwardRef<
  HTMLButtonElement,
  DataTableIconActionButtonProps
>(({ tone = "default", className, ...props }, ref) => {
  return (
    <Button
      ref={ref}
      variant="ghost"
      size="icon-sm"
      className={cn(ACTION_TONE_CLASSES[tone], className)}
      {...props}
    />
  );
});
DataTableIconActionButton.displayName = "DataTableIconActionButton";

const DataTableActionsGroup = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("inline-flex items-center justify-end gap-1", className)}
    {...props}
  />
));
DataTableActionsGroup.displayName = "DataTableActionsGroup";

/**
 * A row's action buttons in a kit table's pinned "actions" column: at the
 * cell's trailing edge, close enough that three fit a 112px column.
 */
const DataTableRowActions = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex items-center justify-end gap-0.5", className)}
    {...props}
  />
));
DataTableRowActions.displayName = "DataTableRowActions";

const DEFAULT_ACTIONS_CONTENT_CLASS = "inline-flex items-center justify-end gap-1";

const DataTableActionsCell = ({
  children,
  className,
  contentClassName,
  stopRowClick = false,
}: DataTableActionsCellProps) => {
  const handleClick: MouseEventHandler<HTMLTableCellElement> | undefined =
    stopRowClick ? (event) => event.stopPropagation() : undefined;

  return (
    <TableCell
      // data-dt-pinned hands the frosted-glass treatment (translucent +
      // backdrop blur, plus the per-row hover / muted / attention tints) to
      // the shared kit CSS (index.css [data-dt-pinned]) — the same treatment
      // the data-table kit gives its own pinned cells, so hand-built rows
      // (e.g. register-closure suggestion rows) match.
      data-dt-pinned="right"
      className={cn(
        "sticky right-0 z-[1] w-[1%] whitespace-nowrap text-right",
        className,
      )}
      onClick={handleClick}
    >
      <div
        className={cn(
          DEFAULT_ACTIONS_CONTENT_CLASS,
          contentClassName,
        )}
      >
        {children}
      </div>
    </TableCell>
  );
};

export {
  DataTableActionsCell,
  DataTableActionsGroup,
  DataTableActionsHead,
  DataTableIconActionButton,
  DataTableRowActions,
};
