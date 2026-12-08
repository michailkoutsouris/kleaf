import * as React from "react";

import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useContainedWheelScroll } from "@/hooks/use-contained-wheel-scroll";
import { cn } from "@/lib/utils";

interface SearchableCommandPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: React.ReactElement;
  children: React.ReactNode;
  searchPlaceholder: string;
  emptyLabel: string;
  filter?: React.ComponentPropsWithoutRef<typeof Command>["filter"];
  align?: React.ComponentPropsWithoutRef<typeof PopoverContent>["align"];
  contentClassName?: string;
  listClassName?: string;
  closeOnChangeKey?: string;
}

export function SearchableCommandPopover({
  open,
  onOpenChange,
  trigger,
  children,
  searchPlaceholder,
  emptyLabel,
  filter,
  align = "start",
  contentClassName,
  listClassName,
  closeOnChangeKey,
}: SearchableCommandPopoverProps) {
  const previousCloseOnChangeKeyRef = React.useRef(closeOnChangeKey);
  const { scrollRef: listRef, handleWheel: handleListWheel } =
    useContainedWheelScroll<HTMLDivElement>();

  React.useEffect(() => {
    if (closeOnChangeKey === undefined) {
      previousCloseOnChangeKeyRef.current = undefined;
      return;
    }

    if (previousCloseOnChangeKeyRef.current !== closeOnChangeKey) {
      previousCloseOnChangeKeyRef.current = closeOnChangeKey;
      onOpenChange(false);
      return;
    }

    previousCloseOnChangeKeyRef.current = closeOnChangeKey;
  }, [closeOnChangeKey, onOpenChange]);

  return (
    <Popover open={open} onOpenChange={onOpenChange} modal>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align={align}
        className={contentClassName}
      >
        <Command className="w-full" filter={filter}>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList
            ref={listRef}
            className={cn(
              "kleaf-scrollbar-hidden overscroll-contain",
              listClassName,
            )}
            onWheelCapture={handleListWheel}
          >
            <CommandEmpty>{emptyLabel}</CommandEmpty>
            {children}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
