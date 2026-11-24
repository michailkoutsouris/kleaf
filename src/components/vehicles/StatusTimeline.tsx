// Horizontal status timeline with clickable checkpoints. Used in
// the Vehicles operation tables to show the current state of a
// repair order / appointment / sales listing / rental agreement and
// let the user click a checkpoint to advance (or revert) the process.

import { Check, Circle, X, type LucideIcon } from "@/components/ui/phosphor-icons";
import { useState } from "react";

import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface StatusStep<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** Hide the step from the timeline (used for terminal "side" states). */
  hidden?: boolean;
  /** Disable clicking this step. */
  locked?: boolean;
}

interface StatusSideState<T extends string> {
  value: T;
  label: string;
  tone?: "destructive" | "muted";
  icon?: "x";
}

interface StatusTimelineProps<T extends string> {
  steps: StatusStep<T>[];
  current: T;
  /** Fired when the user clicks a step. May be async. */
  onSelect?: (next: T, previous: T) => Promise<void> | void;
  disabled?: boolean;
  /** Out-of-flow side states (e.g. cancelled / no_show / withdrawn). */
  sideStates?: StatusSideState<T>[];
  className?: string;
}

export function StatusTimeline<T extends string>({
  steps,
  current,
  onSelect,
  disabled = false,
  sideStates,
  className,
}: StatusTimelineProps<T>) {
  const { toast } = useToast();
  const [pendingValue, setPendingValue] = useState<T | null>(null);

  const visibleSteps = steps.filter((step) => !step.hidden);
  const currentIndex = visibleSteps.findIndex(
    (step) => step.value === current,
  );

  const sideState = sideStates?.find((side) => side.value === current);
  const isSideState = Boolean(sideState);

  const handleClick = async (step: StatusStep<T>) => {
    if (disabled || step.locked) return;
    if (step.value === current) return;
    if (!onSelect) return;
    setPendingValue(step.value);
    try {
      await onSelect(step.value, current);
    } catch (error) {
      toast({
        title: t("Couldn't update"),
        description:
          error instanceof Error ? error.message : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setPendingValue(null);
    }
  };

  const handleSideClick = async (side: StatusSideState<T>) => {
    if (disabled) return;
    if (side.value === current) return;
    if (!onSelect) return;
    setPendingValue(side.value);
    try {
      await onSelect(side.value, current);
    } catch (error) {
      toast({
        title: t("Couldn't update"),
        description:
          error instanceof Error ? error.message : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setPendingValue(null);
    }
  };

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div
        role="list"
        aria-label={t("Status")}
        className="flex w-full items-start"
      >
        {visibleSteps.map((step, index) => {
          const isCurrent = !isSideState && step.value === current;
          const isPast = !isSideState && currentIndex > -1 && index < currentIndex;
          const isFuture =
            isSideState ||
            (currentIndex > -1 && index > currentIndex) ||
            currentIndex === -1;
          const isPending = pendingValue === step.value;
          const isInteractive =
            !disabled && !step.locked && step.value !== current;

          const StepIcon = step.icon ?? Circle;

          const dotClass = cn(
            "relative z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border transition-colors duration-200",
            isCurrent &&
              "border-primary bg-primary text-primary-foreground shadow-sm",
            isPast &&
              "border-primary/60 bg-primary/15 text-primary",
            isFuture &&
              "border-border bg-background text-muted-foreground",
            isInteractive &&
              "cursor-pointer hover:border-primary hover:text-foreground",
            isPending && "animate-pulse",
          );

          const labelClass = cn(
            "mt-1 block text-[0.66rem] font-medium leading-tight",
            isCurrent ? "text-foreground" : "text-muted-foreground",
            isInteractive && "group-hover:text-foreground",
          );

          const segmentClass = cn(
            "absolute left-1/2 right-[-50%] top-3 h-px transition-colors duration-200",
            isCurrent
              ? "border-t border-dotted border-primary/70 bg-transparent"
              : isPast
                ? "bg-primary/50"
                : "bg-border",
          );

          return (
            <div
              key={step.value}
              role="listitem"
              className="relative flex flex-1 justify-center"
              data-testid={`status-step-${step.value}`}
            >
              {index < visibleSteps.length - 1 ? (
                <span className={segmentClass} aria-hidden="true" />
              ) : null}
              <button
                type="button"
                disabled={!isInteractive}
                aria-current={isCurrent ? "step" : undefined}
                aria-label={`${t("Move to")} ${t(step.label)}`}
                title={t(step.label)}
                className={cn(
                  "group flex min-w-0 flex-col items-center text-center",
                  isInteractive ? "cursor-pointer" : "cursor-default",
                )}
                onClick={() => handleClick(step)}
              >
                <span className={dotClass}>
                  {isPast ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <StepIcon className="h-3.5 w-3.5" />
                  )}
                </span>
                <span className={cn(labelClass, "w-full px-1")}>
                  {t(step.label)}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {sideStates && sideStates.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {sideStates.map((side) => {
            const isActive = side.value === current;
            const isPending = pendingValue === side.value;
            const isInteractive = !disabled && !isActive;

            return (
              <button
                key={side.value}
                type="button"
                disabled={!isInteractive}
                aria-pressed={isActive}
                title={t(side.label)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.65rem] font-medium transition-colors duration-200",
                  isActive && side.tone === "destructive" &&
                    "border-destructive bg-destructive/10 text-destructive",
                  isActive && side.tone !== "destructive" &&
                    "border-muted-foreground/40 bg-muted text-muted-foreground",
                  !isActive &&
                    "border-border bg-background text-muted-foreground",
                  isInteractive &&
                    "cursor-pointer hover:border-foreground hover:text-foreground",
                  isPending && "animate-pulse",
                )}
                onClick={() => handleSideClick(side)}
              >
                {side.icon === "x" ? (
                  <X className="h-3 w-3" />
                ) : null}
                <span>{t(side.label)}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
