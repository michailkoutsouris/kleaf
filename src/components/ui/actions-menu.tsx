import { Fragment, useRef, type ComponentType } from "react";

import { ACTION_TONES, type ActionsDialogSection } from "@/components/ui/actions-dialog";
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

interface ActionsMenuProps {
  /** The record's actions, in groups a rule divides. Section titles are not shown. */
  sections: ActionsDialogSection[];
  /** Runs the chosen action, once the menu has closed (so a dialog it opens takes the focus). */
  onAction: (key: string) => void;
  /** The trigger's name; defaults to More actions. */
  label?: string;
  disabled?: boolean;
  /** The trigger's glyph; defaults to the dots. */
  icon?: ComponentType<{ className?: string }>;
  align?: "start" | "end";
}

/**
 * A record's rarer actions, behind a row's "More actions" button: a menu of every action the
 * record has, in groups divided by a rule. An action that cannot run now stays in the list,
 * greyed, and says why under the pointer or the keys.
 */
export function ActionsMenu({
  sections,
  onAction,
  label = t("More actions"),
  disabled,
  icon: Icon = MoreHorizontal,
  align = "end",
}: ActionsMenuProps) {
  const chosen = useRef<string | null>(null);
  const groups = sections.filter((section) => section.options.length > 0);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <DataTableIconActionButton aria-label={label} disabled={disabled}>
          <Icon />
        </DataTableIconActionButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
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
