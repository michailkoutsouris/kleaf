import * as React from "react";

import { Text } from "@/components/ui/typography";
import { cn } from "@/lib/utils";

// `title` is our slot (any node), not the HTML tooltip attribute.
type SectionHeaderProps = Omit<React.HTMLAttributes<HTMLDivElement>, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
};

const SectionHeader = React.forwardRef<HTMLDivElement, SectionHeaderProps>(
  ({ title, description, actions, className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "flex flex-col gap-2 md:flex-row md:items-center md:justify-between",
        className,
      )}
      {...props}
    >
      <div className="space-y-1">
        <Text as="h2" variant="sectionTitle">
          {title}
        </Text>
        {description ? <Text variant="muted">{description}</Text> : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  ),
);

SectionHeader.displayName = "SectionHeader";

export { SectionHeader };
