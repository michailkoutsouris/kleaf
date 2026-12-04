import { cn } from "@/lib/utils";

/** A colour someone gave their own data (a calendar, a staff member), as a small dot beside its name. */
export function ColorDot({ color, className }: { color?: string | null; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-2 shrink-0 rounded-full", className)}
      style={color ? { backgroundColor: color } : undefined}
    />
  );
}
