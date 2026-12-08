import { WarningCircleIcon } from "@/components/ui/phosphor-icons";

import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface ExternalChangeBannerProps {
  className?: string;
}

export const ExternalChangeBanner = ({ className }: ExternalChangeBannerProps) => (
  <div
    role="alert"
    className={cn(
      "flex items-center gap-2 rounded-md border border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-bg))] px-3 py-2 text-xs text-[hsl(var(--warning-foreground))]",
      className,
    )}
  >
    <WarningCircleIcon className="h-3.5 w-3.5 shrink-0" />
    {t("This record was modified by another session. Close and reopen to see the latest data.")}
  </div>
);
