import { Fragment, useRef, type ComponentType, type ReactElement } from "react";

import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MoreHorizontal } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type ActionsMenuOption = {
  key: string;
  icon: ComponentType<{ className?: string }>;
  /** What the action means, from `ACTION_TONES`; `danger` turns the item red. */
  accent: string;
  title: string;
  description: string;
  /** Default true. An option that cannot run now stays listed, greyed, with `reason`. */
  enabled?: boolean;
  /** Why the option cannot run now; falls back to the description. */
  reason?: string;
};

export type ActionsMenuSection = {
  key: string;
  /** Names the group for assistive tech; not shown. */
  title?: string;
  options: ActionsMenuOption[];
};

/**
 * Tones for an action, by what it means (never by module): `neutral` for a plain
 * step, `info` for the one that moves the record on, `success`, `warning` and
 * `danger` for what their names say.
 */
export const ACTION_TONES = {
  neutral: "kleaf-tone-neutral border-transparent",
  info: "kleaf-tone-accent border-transparent",
  success: "kleaf-tone-success border-transparent",
  warning: "kleaf-tone-warning border-transparent",
  danger: "kleaf-tone-destructive border-transparent",
} as const;

interface ActionsMenuProps {
  /** The record's actions, in groups a rule divides. Section titles are not shown. */
  sections: ActionsMenuSection[];
  /** Runs the chosen action, once the menu has closed (so a dialog it opens takes the focus). */
  onAction: (key: string) => void;
  /** The trigger's name; defaults to More actions. */
  label?: string;
  disabled?: boolean;
  /** A button of the caller's own to open the menu (a dialog's sidecar Actions); defaults to the row's dots button. */
  trigger?: ReactElement;
}

/**
 * A record's rarer actions, behind a row's "More actions" button: a menu of every action the
 * record has, in groups divided by a rule. An action that cannot run now stays in the list,
 * greyed, and says why under the pointer or the keys.
 */
export function ActionsMenu({ sections, onAction, label = t("More actions"), disabled, trigger }: ActionsMenuProps) {
  const chosen = useRef<string | null>(null);
  const groups = sections.filter((section) => section.options.length > 0);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        {trigger ?? (
          <DataTableIconActionButton aria-label={label}>
            <MoreHorizontal />
          </DataTableIconActionButton>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={() => {
          const key = chosen.current;
          chosen.current = null;
          if (key) onAction(key);
        }}
      >
        {groups.map((section, index) => (
          <Fragment key={section.key}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuGroup aria-label={section.title}>
              {section.options.map((option) => {
                const off = option.enabled === false;
                const reason = off ? (option.reason ?? option.description) : undefined;
                const danger = option.accent === ACTION_TONES.danger;
                return (
                  <DropdownMenuItem
                    key={option.key}
                    aria-disabled={off || undefined}
                    aria-description={reason}
                    data-reason={reason}
                    data-tip={reason}
                    className={cn(danger && !off && "text-destructive")}
                    onSelect={(event) => {
                      if (off) event.preventDefault();
                      else chosen.current = option.key;
                    }}
                  >
                    <option.icon className={cn("h-4 w-4 shrink-0", danger && !off ? "text-destructive" : "text-muted-foreground")} />
                    {option.title}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
