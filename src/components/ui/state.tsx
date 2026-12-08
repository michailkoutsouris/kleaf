import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ArrowClockwiseIcon, WarningCircleIcon } from "@/components/ui/phosphor-icons";
import { Text } from "@/components/ui/typography";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const stateSurfaceVariants = cva(
  // No frame of its own: an empty state sits inside the card or table it explains.
  "flex flex-col items-center justify-center text-center",
  {
    variants: {
      density: {
        default: "gap-2 px-6 py-10",
        compact: "gap-2 px-4 py-6",
      },
    },
    defaultVariants: {
      density: "default",
    },
  }
);

type EmptyStateProps = Omit<React.HTMLAttributes<HTMLDivElement>, "title"> &
  VariantProps<typeof stateSurfaceVariants> & {
    icon?: React.ReactNode;
    title: React.ReactNode;
    description?: React.ReactNode;
    action?: React.ReactNode;
  };

const EmptyState = ({
  icon,
  title,
  description,
  action,
  density,
  className,
  ...props
}: EmptyStateProps) => (
  <div className={cn(stateSurfaceVariants({ density }), className)} {...props}>
    {icon ? (
      <div className="kleaf-icon-tile mb-1 size-11 rounded-lg [&_svg]:size-5">
        {icon}
      </div>
    ) : null}
    <Text className="font-medium text-heading">{title}</Text>
    {description ? <Text variant="muted" className="max-w-sm text-control">{description}</Text> : null}
    {/* One action or several (outline first, the primary last), side by side. */}
    {action ? <div className="flex flex-wrap justify-center gap-2 pt-3">{action}</div> : null}
  </div>
);

/* ── State surfaces ────────────────────────────────────────────────────
   What a page, a list or a dialog shows instead of its content, each with
   one home:

   • loading: the content's own shape (`DataTable loading`, the page shell's
     `state="loading"`, the skeletons in ui/skeleton.tsx);
   • error: ErrorState, what happened and Try again (the page shell's
     `state="error"` frames it in a card);
   • empty (there are no records yet, or the record is missing): ZeroState,
     an EmptyState in a card, with the action that adds the first one or
     leads away; it replaces the whole table, there are no columns worth
     showing;
   • no match (filters hide every record): DataTable's `emptyContent`. */

/** EmptyState in its own card: a list with no records yet, a record that is not there. */
const ZeroState = (props: EmptyStateProps) => (
  <Card>
    <CardContent className="py-10">
      <EmptyState {...props} />
    </CardContent>
  </Card>
);

/** Something that could not be loaded: what happened and a way to try again. */
const ErrorState = ({
  title = t("Unable to load data. Please try again."),
  message,
  onRetry,
  className,
}: {
  title?: React.ReactNode;
  message?: React.ReactNode;
  onRetry?: () => void;
  className?: string;
}) => (
  <EmptyState
    role="alert"
    density="compact"
    className={cn("py-8", className)}
    icon={<WarningCircleIcon className="text-destructive" />}
    title={title}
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

/** A short list inside a dialog or a section with nothing in it yet: one quiet line, no icon. */
const EmptyLine = ({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) => (
  <p className={cn("text-control text-muted-foreground", className)} {...props} />
);

/** Above a list whose refresh failed: it still shows the rows loaded last. */
const StaleDataNotice = ({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) => (
  <p
    className={cn("rounded-md border-hairline border-border bg-fill-sunken px-3 py-2 text-sm text-muted-foreground", className)}
    {...props}
  >
    {t("This list couldn't be refreshed. It shows what was loaded last.")}
  </p>
);

export { EmptyLine, EmptyState, ErrorState, StaleDataNotice, ZeroState };
