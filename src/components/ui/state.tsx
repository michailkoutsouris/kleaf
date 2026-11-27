import * as React from "react";
import { Loader2 } from "@/components/ui/phosphor-icons";
import { cva, type VariantProps } from "class-variance-authority";

import { Text } from "@/components/ui/typography";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const stateSurfaceVariants = cva(
  "flex flex-col items-center justify-center rounded-md border border-dashed border-border bg-secondary/30 text-center",
  {
    variants: {
      density: {
        default: "gap-3 px-6 py-10",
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
    {icon ? <div className="text-muted-foreground">{icon}</div> : null}
    <Text className="font-medium">{title}</Text>
    {description ? <Text variant="muted" className="max-w-md">{description}</Text> : null}
    {action ? <div className="pt-1">{action}</div> : null}
  </div>
);

type LoadingStateProps = React.HTMLAttributes<HTMLDivElement> &
  VariantProps<typeof stateSurfaceVariants> & {
    label?: React.ReactNode;
  };

const LoadingState = ({ label = t("Loading..."), density, className, ...props }: LoadingStateProps) => (
  <div className={cn(stateSurfaceVariants({ density }), className)} {...props}>
    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    <Text variant="muted">{label}</Text>
  </div>
);

/** Above a list whose refresh failed: it still shows the rows loaded last. */
const StaleDataNotice = ({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) => (
  <p
    className={cn("rounded-md border border-border bg-secondary/30 px-3 py-2 text-sm text-muted-foreground", className)}
    {...props}
  >
    {t("This list couldn't be refreshed. It shows what was loaded last.")}
  </p>
);

export { EmptyState, LoadingState, StaleDataNotice };
