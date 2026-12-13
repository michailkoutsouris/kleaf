// The window has no native title bar (desktop/window-chrome.ts). Where the OS
// draws no window buttons (Windows, Linux), the shell's top bar (at its right
// end) and the gate's logo bar show these: the application menu, which a frameless window has no menu
// bar for, then minimise, maximise or restore, and close. On macOS the traffic
// lights and the system menu bar do the same job and this renders nothing.
import { Fragment, useEffect, useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FolderOpenIcon, LockIcon, SignOutIcon, CornersOutIcon, ListIcon, CornersInIcon, PlusIcon, MagnifyingGlassPlusIcon, MagnifyingGlassMinusIcon } from "@/components/ui/phosphor-icons";
import { desktopOnly, type DesktopProps } from "@/components/desktop/desktop-only";
import { desktop } from "@/lib/desktop";
import { ariaShortcut, MENU_COMMANDS, platformOf, type KleafDesktop, type MenuCommand, type WindowState } from "@/shared/desktop-contract";
import { t } from "@/lib/i18n";

const RESTING: WindowState = { maximized: false, fullScreen: false };

// One menu button holds both native menus, so Quit, last in File, goes to the very end, as an app menu ends.
const BUTTON_COMMANDS = [...MENU_COMMANDS.filter(({ id }) => id !== "quit"), ...MENU_COMMANDS.filter(({ id }) => id === "quit")];

/** This window's state, kept current by the shell. */
export function useWindowState(api: KleafDesktop | undefined = desktop): WindowState {
  const [state, setState] = useState(RESTING);
  useEffect(() => {
    if (!api) return;
    let live = true;
    void api.windowState().then((now) => live && setState(now));
    const stop = api.onWindowState(setState);
    return () => {
      live = false;
      stop();
    };
  }, [api]);
  return state;
}

/** Whether macOS's traffic lights sit over the window's top-left corner (they leave in full screen). */
export const hasTrafficLights = (api: KleafDesktop | undefined, state: WindowState) =>
  !!api && platformOf(api.windowChrome.platform) === "mac" && api.windowChrome.controls === "native" && !state.fullScreen;

// One-pixel glyphs on a 10px grid, as the OS draws them.
const glyph = { width: 10, height: 10, viewBox: "0 0 10 10", fill: "none", stroke: "currentColor", strokeWidth: 1, "aria-hidden": true } as const;

const ICONS: Record<MenuCommand, typeof LockIcon> = {
  "new-window": PlusIcon,
  "open-business-file": FolderOpenIcon,
  lock: LockIcon,
  "zoom-in": MagnifyingGlassPlusIcon,
  "zoom-out": MagnifyingGlassMinusIcon,
  "reset-zoom": CornersInIcon,
  "toggle-full-screen": CornersOutIcon,
  quit: SignOutIcon,
};

export const WindowControls = desktopOnly(function WindowControls({ api }: DesktopProps) {
  const state = useWindowState(api);
  if (api.windowChrome.controls !== "custom") return null;
  const restore = state.maximized || state.fullScreen;

  return (
    <div className="kleaf-no-drag ml-1 flex shrink-0 items-center self-stretch" data-window-controls>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="kleaf-window-control" data-control="menu" aria-label={t("Application menu")} data-tip={t("Application menu")}>
            <ListIcon className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={4} className="min-w-[11rem]">
          {BUTTON_COMMANDS.map(({ id, label, ...command }, index) => {
            const Icon = ICONS[id];
            // The native menus' order and separators, with one more where the View menu starts.
            const separated = "separated" in command || (index > 0 && BUTTON_COMMANDS[index - 1].menu !== command.menu);
            return (
              <Fragment key={id}>
                {separated ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem aria-keyshortcuts={ariaShortcut(id, platformOf(api.windowChrome.platform))} onClick={() => void api.menuCommand(id)}>
                  <Icon className="size-4" />
                  {t(label)}
                </DropdownMenuItem>
              </Fragment>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      <button type="button" className="kleaf-window-control" data-control="minimize" aria-label={t("Minimize")} data-tip={t("Minimize")} onClick={() => void api.windowControl("minimize")}>
        <svg {...glyph}>
          <path d="M0 5.5h10" />
        </svg>
      </button>
      <button
        type="button"
        className="kleaf-window-control"
        data-control="maximize"
        aria-label={restore ? t("Restore") : t("Maximize")}
        data-tip={restore ? t("Restore") : t("Maximize")}
        onClick={() => void api.windowControl("toggle-maximize")}
      >
        <svg {...glyph}>{restore ? <path d="M2.5 2.5v-2h7v7h-2M.5 2.5h7v7h-7z" /> : <path d="M.5.5h9v9h-9z" />}</svg>
      </button>
      <button type="button" className="kleaf-window-control" data-control="close" aria-label={t("Close window")} data-tip={t("Close window")} onClick={() => void api.windowControl("close")}>
        <svg {...glyph}>
          <path d="M0 0l10 10M10 0L0 10" />
        </svg>
      </button>
    </div>
  );
});
