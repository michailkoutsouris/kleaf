import * as React from "react";

import { Card, CardContent } from "@/components/ui/card";
import { Text } from "@/components/ui/typography";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

// `title` is our slot (any node), not the HTML tooltip attribute. A page's tab is the
// title of what it holds, so the one block that fills a tab has no title of its own:
// its header is then only the line of help and the actions.
type SectionHeaderProps = Omit<React.HTMLAttributes<HTMLDivElement>, "title"> & {
  title?: React.ReactNode;
  /** A status badge after the title (a bank account's "Active"). */
  badge?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
};

const SectionHeader = React.forwardRef<HTMLDivElement, SectionHeaderProps>(
  ({ title, badge, description, actions, className, ...props }, ref) => (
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
            <div className="flex flex-wrap items-center gap-2">
              <Text as="h2" variant="sectionTitle">
                {title}
              </Text>
              {badge}
            </div>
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
  badge?: React.ReactNode;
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
  ({ title, badge, description, actions, className, children, ...props }, ref) => (
    <section ref={ref} className={cn("space-y-3", className)} {...props}>
      <SectionHeader title={title} badge={badge} description={description} actions={actions} />
      {children}
    </section>
  ),
);
PageSection.displayName = "PageSection";

/** A record's notes on its detail page, read-only, in their own section. Renders nothing when there are none. */
function NotesPageSection({ notes }: { notes: string | null | undefined }) {
  if (!notes) return null;
  return (
    <PageSection title={t("Notes")}>
      <Card>
        <CardContent className="whitespace-pre-wrap pt-4 text-sm">{notes}</CardContent>
      </Card>
    </PageSection>
  );
}

export { NotesPageSection, PageSection, SectionHeader };
