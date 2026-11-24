import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface LineItemSectionShellProps {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  isEmpty?: boolean;
  emptyState?: ReactNode;
  children?: ReactNode;
  summary?: ReactNode;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  summaryClassName?: string;
}

const LineItemSectionShell = ({
  title,
  description,
  action,
  isEmpty = false,
  emptyState,
  children,
  summary,
  className,
  headerClassName,
  bodyClassName,
  summaryClassName,
}: LineItemSectionShellProps) => {
  const hasHeader = title || description || action;
  const body = isEmpty ? emptyState : children;

  return (
    <div className={cn("space-y-4", className)}>
      {hasHeader ? (
        <div
          className={cn(
            "flex items-center justify-between gap-4",
            headerClassName,
          )}
        >
          <div className="space-y-0">
            {title ? (
              typeof title === "string" ? (
                <h4 className="text-sm font-medium">{title}</h4>
              ) : (
                title
              )
            ) : null}
            {description ? (
              typeof description === "string" ? (
                <p className="text-sm text-muted-foreground">{description}</p>
              ) : (
                description
              )
            ) : null}
          </div>
          {action ? <div className="flex-shrink-0">{action}</div> : null}
        </div>
      ) : null}

      <div className={bodyClassName}>{body}</div>

      {summary ? <div className={summaryClassName}>{summary}</div> : null}
    </div>
  );
};

export { LineItemSectionShell };
