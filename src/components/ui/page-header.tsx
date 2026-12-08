import * as React from "react";
import { Link } from "react-router-dom";

import { CaretRightIcon } from "@/components/ui/phosphor-icons";
import { useSetPageHeading } from "@/context/PageActionsContext";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* ── A page's heading ──────────────────────────────────────────────────
   In the shell the heading belongs to the page panel's head (Layout),
   the row at the top that pins as a slim strip when the page scrolls:

   • a list page, or any page with no breadcrumbs: the title is the
     head's h1 and this renders nothing for it;
   • a detail page (it passes `breadcrumbs`): the head shows the
     breadcrumbs, and the record's own heading (name, key facts) stays
     here as the h1, with its `description` and `actions`.

   Outside the shell (a page rendered alone) the heading is drawn here,
   so a page always has exactly one h1. */

interface PageHeaderProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  title: React.ReactNode;
  /** A detail page's line under its heading. A list page has none: its title is in the panel's head. */
  description?: React.ReactNode;
  /** In-page actions beside a detail page's heading. Page-level actions go to the panel's head (`useSetPageActions`). */
  actions?: React.ReactNode;
  /** A detail page's trail (`<Breadcrumbs>`), shown in the panel's head. */
  breadcrumbs?: React.ReactNode;
  /** What stands for the record beside its heading: an avatar or an icon tile. */
  media?: React.ReactNode;
  /** A detail page's one status badge, after its heading. */
  badge?: React.ReactNode;
}

const PageHeader = ({ title, description, actions, breadcrumbs, media, badge, className, ...props }: PageHeaderProps) => {
  const inShell = useSetPageHeading(title, breadcrumbs);
  const ownHeading = !inShell || Boolean(breadcrumbs);
  if (!ownHeading && !actions) return null;

  return (
    <div className={cn("flex items-end justify-between gap-3 px-[var(--radius-lg)]", className)} {...props}>
      {ownHeading ? (
        <div className="flex min-w-0 items-center gap-4">
          {media ? <div className="shrink-0">{media}</div> : null}
          <div className="min-w-0 space-y-1">
            {!inShell && breadcrumbs ? <div className="text-sm text-muted-foreground">{breadcrumbs}</div> : null}
            {badge ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="kleaf-header-title">{title}</h1>
                {badge}
              </div>
            ) : (
              <h1 className="kleaf-header-title">{title}</h1>
            )}
            {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
          </div>
        </div>
      ) : null}
      {actions ? <div className="ms-auto flex flex-wrap items-center justify-end gap-2">{actions}</div> : null}
    </div>
  );
};

type Crumb = {
  label: React.ReactNode;
  /** Where the crumb leads; the last crumb is the current page and takes none. */
  to?: string;
};

/** A detail page's trail: the module, then the record. Two levels are enough; the sidebar shows the rest. */
const Breadcrumbs = ({ items, className }: { items: Crumb[]; className?: string }) => (
  <nav aria-label={t("Breadcrumb")} className={cn("min-w-0", className)}>
    <ol className="flex min-w-0 items-center gap-1.5 text-control">
      {items.map((item, index) => {
        const current = index === items.length - 1;
        return (
          <li key={index} className={cn("flex items-center gap-1.5", current ? "min-w-0" : "shrink-0")}>
            {index > 0 ? <CaretRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground/70" /> : null}
            {item.to && !current ? (
              <Link to={item.to} className="rounded-sm font-medium text-muted-foreground hover:text-foreground">
                {item.label}
              </Link>
            ) : (
              <span aria-current={current ? "page" : undefined} className="truncate font-medium text-heading">
                {item.label}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  </nav>
);

type Fact = { label: React.ReactNode; value: React.ReactNode };

/**
 * A record's key facts, on one line under its heading: label and value pairs
 * (a code, a type, a date). Five at most; the rest belongs in a section.
 */
const DetailFacts = ({ items, className }: { items: Fact[]; className?: string }) => (
  <dl className={cn("flex flex-wrap gap-x-5 gap-y-1 text-control", className)}>
    {items.map((item, index) => (
      <div key={index} className="flex min-w-0 items-baseline gap-1.5">
        <dt className="shrink-0 text-muted-foreground">{item.label}</dt>
        <dd className="min-w-0 truncate font-medium text-foreground">{item.value}</dd>
      </div>
    ))}
  </dl>
);

/**
 * A block of facts inside a detail page's section or card: one label and
 * value per row, divided by hairlines. No icon, tile or tint per row: the
 * label does the work.
 */
const FactList = ({ items, className }: { items: Fact[]; className?: string }) => (
  <dl className={cn("divide-y divide-border", className)}>
    {items.map((item, index) => (
      <div key={index} className="flex items-center justify-between gap-4 py-2.5 text-control first:pt-0 last:pb-0">
        <dt className="shrink-0 text-muted-foreground">{item.label}</dt>
        <dd className="flex min-w-0 items-center justify-end gap-2 text-right font-medium text-foreground">{item.value}</dd>
      </div>
    ))}
  </dl>
);

export { Breadcrumbs, DetailFacts, FactList, PageHeader };
export type { Crumb, Fact };
