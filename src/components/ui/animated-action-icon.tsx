import { cn } from "@/lib/utils";

interface AnimatedActionIconProps {
  className?: string;
}

/**
 * The add icon of a page's primary (cobalt) add button: a plain "+" that pops
 * in on mount and does a quarter-turn while its button is hovered. Only the
 * accent button's icon moves on hover; every other icon stays still. The
 * motion lives in `.korvin-animated-plus*` (index.css). Colour follows
 * `currentColor`.
 */
const AnimatedAddIcon = ({ className }: AnimatedActionIconProps) => (
  <span
    aria-hidden="true"
    className={cn(
      "korvin-animated-plus pointer-events-none inline-flex h-4 w-4 items-center justify-center text-current",
      className,
    )}
  >
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      className="korvin-animated-plus-mark h-full w-full"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  </span>
);

export { AnimatedAddIcon };
