import * as React from "react";

import { Text } from "@/components/ui/typography";
import { cn } from "@/lib/utils";

// `title` is our slot (any node), not the HTML tooltip attribute. A page's tab is the
// title of what it holds, so the one block that fills a tab has no title of its own:
// its header is then only the line of help and the actions.
type SectionHeaderProps = Omit<React.HTMLAttributes<HTMLDivElement>, "title"> & {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
};

const SectionHeader = React.forwardRef<HTMLDivElement, SectionHeaderProps>(
  ({ title, description, actions, className, ...props }, ref) => (
    <div
      ref={ref}
      data-section-header=""
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 px-[var(--radius-lg)]",
        className,
      )}
      {...props}
    >
      {title || description ? (
        <div className="min-w-0 flex-[1_1_12rem] space-y-1">
          {title ? (
            <Text as="h2" variant="sectionTitle">
              {title}
            </Text>
          ) : null}
          {description ? <Text variant="muted">{description}</Text> : null}
        </div>
      ) : null}
      {actions ? (
        <div className="ms-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  ),
);

SectionHeader.displayName = "SectionHeader";

type PageSectionProps = Omit<React.HTMLAttributes<HTMLElement>, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Section-level actions (Add, Save), right-aligned in the header. */
  actions?: React.ReactNode;
};

/**
 * A titled part of a page: a `SectionHeader` over its content. Detail pages
 * are a stack of these (a related list, a chart, a block of facts); settings
 * pages use it as `SettingsSection`.
 */
const PageSection = React.forwardRef<HTMLElement, PageSectionProps>(
  ({ title, description, actions, className, children, ...props }, ref) => (
    <section ref={ref} className={cn("space-y-3", className)} {...props}>
      <SectionHeader title={title} description={description} actions={actions} />
      {children}
    </section>
  ),
);
PageSection.displayName = "PageSection";

export { PageSection, SectionHeader };
