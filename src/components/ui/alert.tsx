import * as React from "react";

import { TONE_ICON, TONE_TINT, type Tone, type ToneIcon } from "@/components/ui/tone";
import { cn } from "@/lib/utils";

/* THE inline notice (a warning in a dialog, a failed refresh, an empty
   settings section): a 6px box in a tone. A warning or danger notice leads
   with its tone's glyph (TONE_ICON); pass `icon` for another or `icon={null}`
   for none. Pass role="note" for a notice that is there from the start; the
   default role="alert" announces it when it appears. */
const ALERT_CLASS =
  "relative w-full rounded-md border px-3 py-2.5 text-sm [&>svg~*]:pl-6 [&>svg]:absolute [&>svg]:left-3 [&>svg]:top-3 [&>svg]:size-4";

/* `neutral` is a sunken box with a hairline; a status is its tone's tint. */
const ALERT_TONE = {
  neutral: "border-border bg-fill-sunken text-foreground [&>svg]:text-muted-foreground",
  warning: `${TONE_TINT.warning} border-transparent`,
  danger: `${TONE_TINT.danger} border-transparent`,
} satisfies Partial<Record<Tone, string>>;

const Alert = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { tone?: keyof typeof ALERT_TONE; icon?: ToneIcon | null }
>(({ className, tone = "neutral", icon, children, ...props }, ref) => {
  const Icon = icon === null ? null : (icon ?? (tone === "neutral" ? null : TONE_ICON[tone]));
  return (
    <div ref={ref} role="alert" className={cn(ALERT_CLASS, ALERT_TONE[tone], className)} {...props}>
      {Icon ? <Icon aria-hidden="true" /> : null}
      {children}
    </div>
  );
});
Alert.displayName = "Alert";

const AlertTitle = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLHeadingElement>>(
  ({ className, ...props }, ref) => (
    <h5 ref={ref} className={cn("mb-1 font-medium leading-5", className)} {...props} />
  ),
);
AlertTitle.displayName = "AlertTitle";

const AlertDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn("text-sm [&_p]:leading-relaxed", className)} {...props} />
  ),
);
AlertDescription.displayName = "AlertDescription";

export { Alert, AlertTitle, AlertDescription };
