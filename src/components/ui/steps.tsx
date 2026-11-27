import * as React from "react";

import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Where the person is in a step-by-step flow (DESIGN.md, "Multi-step flow"):
 * "Step 2 of 4" over one bar per step, the ones done and the current one
 * filled. The filled share grows as they go, so the end is always in sight.
 * The text carries the meaning; the bars are decoration.
 */
function StepProgress({ step, total, className }: { step: number; total: number; className?: string }) {
  const label = t("Step {{step}} of {{total}}").replace("{{step}}", String(step)).replace("{{total}}", String(total));
  return (
    <div className={cn("space-y-2", className)}>
      <p className="text-xs font-medium text-muted-foreground" aria-current="step">
        {label}
      </p>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => (
          <span
            key={index}
            className={cn(
              "h-1 flex-1 rounded-full transition-colors duration-med ease-korvin",
              index < step ? "bg-primary" : "bg-secondary",
            )}
          />
        ))}
      </div>
    </div>
  );
}

export { StepProgress };
