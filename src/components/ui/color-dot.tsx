import { TONE_FILL, type Tone } from "@/components/ui/tone";
import { cn } from "@/lib/utils";

/**
 * A small round mark beside a name: a colour someone gave their own data (a
 * calendar, a staff member, a vehicle's paint) or a status `tone`. The faint
 * inner edge keeps a white or pale colour visible on a light surface.
 */
export function ColorDot({ color, tone, className }: { color?: string | null; tone?: Tone; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        tone ? TONE_FILL[tone] : "shadow-[inset_0_0_0_1px_hsl(var(--foreground)/0.12)]",
        className,
      )}
      style={color && !tone ? { backgroundColor: color } : undefined}
    />
  );
}
