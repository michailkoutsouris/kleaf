import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface EditableCollectionSectionProps {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  isEmpty?: boolean;
  emptyState?: ReactNode;
  children?: ReactNode;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  scrollable?: boolean;
}

const EditableCollectionSection = ({
  title,
  description,
  action,
  isEmpty = false,
  emptyState,
  children,
  className,
  headerClassName,
  bodyClassName,
  scrollable = false,
}: EditableCollectionSectionProps) => {
  const hasHeader = title || description || action;
  const body = isEmpty ? emptyState : children;

  return (
    <div className={cn("flex flex-col gap-4", className)}>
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
      {scrollable ? (
        <div className={cn("flex-1 min-h-0 overflow-y-auto", bodyClassName)}>
          {body}
        </div>
      ) : (
        <div className={bodyClassName}>{body}</div>
      )}
    </div>
  );
};

export { EditableCollectionSection };
