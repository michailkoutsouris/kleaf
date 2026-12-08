import * as React from "react";
import { MagnifyingGlassIcon, XIcon } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface SearchFieldProps
  extends Omit<React.ComponentProps<typeof Input>, "type"> {
  rootClassName?: string;
  onClear?: () => void;
  clearOnEscape?: boolean;
  clearLabel?: string;
  showShortcutHint?: boolean;
  shortcutHint?: string;
  enableGlobalShortcut?: boolean;
  searchIcon?: React.ReactNode;
}

const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(
  (
    {
      className,
      rootClassName,
      value,
      onClear,
      onKeyDown,
      clearOnEscape = true,
      clearLabel = t("Clear search"),
      showShortcutHint = true,
      shortcutHint = "/",
      enableGlobalShortcut = true,
      searchIcon,
      ...props
    },
    ref
  ) => {
    const inputRef = React.useRef<HTMLInputElement | null>(null);

    const hasValue =
      typeof value === "string" || typeof value === "number"
        ? String(value).length > 0
        : Boolean(inputRef.current?.value);
    const accessoryState = hasValue
      ? "clear"
      : showShortcutHint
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
        !clearOnEscape ||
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
        {searchIcon ? (
          <span className="kleaf-search-icon" aria-hidden="true">
            {searchIcon}
          </span>
        ) : (
          <MagnifyingGlassIcon className="kleaf-search-icon" aria-hidden="true" />
        )}
        <Input
          ref={setRefs}
          type="search"
          value={value}
          onKeyDown={handleKeyDown}
          data-kleaf-search={enableGlobalShortcut ? "true" : undefined}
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
            aria-label={clearLabel}
          >
            <XIcon className="h-4 w-4" />
          </Button>
        ) : showShortcutHint ? (
          <kbd className="kleaf-search-shortcut" aria-hidden="true">
            {shortcutHint}
          </kbd>
        ) : null}
      </div>
    );
  }
);

SearchField.displayName = "SearchField";

export { SearchField };
