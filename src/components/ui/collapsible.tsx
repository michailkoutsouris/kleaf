import * as React from "react";

import { CaretDownIcon } from "@/components/ui/phosphor-icons";
import { cn } from "@/lib/utils";

/** The one open/shut mark of a disclosure: points right while shut, down while open. */
function DisclosureChevron({ open, className }: { open: boolean; className?: string }) {
  return (
    <CaretDownIcon
      aria-hidden="true"
      className={cn(
        "size-4 shrink-0 text-muted-foreground transition-[opacity,transform] duration-fast ease-kleaf motion-reduce:transition-none",
        !open && "-rotate-90",
        className,
      )}
    />
  );
}

/**
 * The button that opens and folds a region: the chevron, then its title.
 * `controls` is the region's id. `wholeRow` stretches its target over the
 * nearest `relative` ancestor, so the whole row opens it.
 */
function DisclosureButton({
  open,
  onToggle,
  controls,
  wholeRow = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"button">, "onClick" | "aria-expanded" | "aria-controls"> & {
  open: boolean;
  onToggle: () => void;
  controls?: string;
  wholeRow?: boolean;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className={cn(
        "inline-flex min-w-0 items-center gap-2 rounded-sm text-left",
        wholeRow && "after:absolute after:inset-0 after:content-['']",
        className,
      )}
      {...props}
    >
      <DisclosureChevron open={open} />
      {children}
    </button>
  );
}

/**
 * Content that slides open and shut in place, such as a card's details or a
 * toolbar's search field. Shut, it is inert as well as hidden from assistive
 * tech, so nothing focusable ever sits in a hidden region.
 */
function CollapsibleRegion({
  open,
  className,
  children,
}: {
  open: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-med ease-kleaf",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        className,
      )}
      aria-hidden={!open}
      // React 18 has no `inert` prop: an empty string renders the attribute.
      {...(open ? {} : { inert: "" })}
    >
      {/* Clipped while it slides, but a ring at the content's edge still shows. */}
      <div className="min-h-0 overflow-clip [overflow-clip-margin:var(--focus-room)]">{children}</div>
    </div>
  );
}

export { CollapsibleRegion, DisclosureButton, DisclosureChevron };
