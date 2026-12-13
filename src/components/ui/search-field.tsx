import * as React from "react";
import { MagnifyingGlassIcon, XIcon } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { registerSearchField } from "@/lib/keyboard-macros";
import { cn } from "@/lib/utils";

interface SearchFieldProps
  extends Omit<React.ComponentProps<typeof Input>, "type"> {
  rootClassName?: string;
  onClear?: () => void;
  /** The page's search: "/" focuses it (the keyboard layer, lib/keyboard-macros.ts), and its hint shows while it is empty. Off inside the command palette. */
  shortcut?: boolean;
}

const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(
  (
    {
      className,
      rootClassName,
      value,
      onClear,
      onKeyDown,
      shortcut = true,
      ...props
    },
    ref
  ) => {
    const inputRef = React.useRef<HTMLInputElement | null>(null);

    React.useEffect(() => {
      if (!shortcut) return;
      return registerSearchField({
        element: () => inputRef.current,
        focus: () => {
          inputRef.current?.focus();
          inputRef.current?.select();
        },
      });
    }, [shortcut]);

    const hasValue =
      typeof value === "string" || typeof value === "number"
        ? String(value).length > 0
        : Boolean(inputRef.current?.value);
    const accessoryState = hasValue
      ? "clear"
      : shortcut
        ? "shortcut"
        : "none";

    const setRefs = (node: HTMLInputElement | null) => {
      inputRef.current = node;

      if (typeof ref === "function") {
        ref(node);
        return;
      }

      if (ref) {
        ref.current = node;
      }
    };

    const handleClear = () => {
      if (onClear) {
        onClear();
        return;
      }

      if (!inputRef.current) {
        return;
      }

      inputRef.current.value = "";
      inputRef.current.dispatchEvent(new Event("input", { bubbles: true }));
    };

    const handleKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (event) => {
      onKeyDown?.(event);

      if (
        event.defaultPrevented ||
        event.key !== "Escape" ||
        !hasValue
      ) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      handleClear();
    };

    return (
      <div
        className={cn("kleaf-search-field", rootClassName)}
        data-accessory={accessoryState}
      >
        <MagnifyingGlassIcon className="kleaf-search-icon" aria-hidden="true" />
        <Input
          ref={setRefs}
          type="search"
          value={value}
          onKeyDown={handleKeyDown}
          className={cn("kleaf-search-input pl-9", className)}
          {...props}
        />
        {hasValue ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="kleaf-search-clear"
            onClick={handleClear}
            aria-label={t("Clear search")}
          >
            <XIcon />
          </Button>
        ) : shortcut ? (
          <Kbd className="kleaf-search-shortcut">/</Kbd>
        ) : null}
      </div>
    );
  }
);

SearchField.displayName = "SearchField";

export { SearchField };
