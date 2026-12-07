import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";

import BrandLogo from "@/components/BrandLogo";
import { AgentConnectionIndicator } from "@/components/agents/AgentConnectionIndicator";
import CommandPalette from "@/components/CommandPalette";
import { DiscreetModeToggle } from "@/components/discreet/DiscreetModeToggle";
import SidebarUserPopup from "@/components/SidebarUserPopup";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { NotificationCenter, useAttentionSync } from "@/components/notifications/NotificationCenter";
import { hasTrafficLights, useWindowState, WindowControls } from "@/components/desktop/WindowControls";
import { Button } from "@/components/ui/button";
import { Bookmark, ChevronDown, Lock, PanelLeftClose, PanelLeftOpen, Search } from "@/components/ui/phosphor-icons";
import { VerticalScrollFades } from "@/components/ui/vertical-scroll-fades";
import { useKeyboardMacro, useMacroLabel } from "@/context/KeyboardMacroContext";
import { usePageActions, usePageHeading } from "@/context/PageActionsContext";
import { desktop } from "@/lib/desktop";
import { blurHiddenAmounts } from "@/lib/discreet-mode";
import { useDiscreet } from "@/lib/formats";
import { t, useLanguage } from "@/lib/i18n";
import {
  DASHBOARD_CODE,
  PEEK_HOLD_MS,
  SEARCH_CODE,
  SEARCH_TRIGGER_SELECTOR,
  TOGGLE_CODE,
  hasOnlyMasterModifier,
  isModalOpen,
  isTextEntryElement,
  navIndexFromCode,
  tabIndexFromCode,
} from "@/lib/keyboard-macros";
import {
  DASHBOARD_PATH,
  NAV_GROUPS,
  NAV_MODULES,
  isNavItemActive,
  type NavGroup,
  type NavItem,
} from "@/lib/navigation";
import { NAV_ITEM_CLASS } from "@/components/ui/nav-item";
import { cn } from "@/lib/utils";

/**
 * The app shell: the top bar and the sidebar on the window's canvas, and the
 * page in a panel.
 *
 * - The top bar is the window's title bar: the sidebar toggle and the logo on
 *   the left (after the traffic lights on macOS), the search in the centre
 *   (the command palette), the notification bell on the right, then the
 *   window buttons on Windows and Linux. It drags the window.
 * - The sidebar lists every module, grouped (lib/navigation.ts), so any screen
 *   is one click away. The top bar's toggle hides it altogether. A group folds
 *   to its heading; folded, it still shows the page you are on.
 * - The panel is the page's own scroll container. Its head carries the page's
 *   title (the h1) or a detail page's breadcrumbs and the page-level actions;
 *   scrolled, the head pins as a slim strip. Pages hand title and actions
 *   over through `PageHeader` and `useSetPageActions`.
 *
 * Layout sits above the routes (App.tsx), so it stays mounted across
 * navigation. `children` is for tests that render it without a router outlet.
 */
interface LayoutProps {
  children?: ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = "kleaf_sidebar_collapsed";
const CLOSED_GROUPS_KEY = "kleaf_nav_closed_groups";

const widthKey = "kleaf_sidebar_width";
const maxPins = 4;
const pinsKey = "kleaf_sidebar_pins";
const minWidth = 192;
const maxWidth = 360;
const clampWidth = (width: number) => Math.max(minWidth, Math.min(maxWidth, width));
const pages = NAV_GROUPS.flatMap(group => group.items);
function readPins(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(pinsKey) ?? "[]");
    const pins = Array.isArray(saved)
      ? [...new Set(saved.filter((path): path is string => pages.some(page => page.path === path)))].slice(0, maxPins)
      : [];
    return pins.includes(DASHBOARD_PATH) ? pins : [DASHBOARD_PATH, ...pins.slice(0, maxPins - 1)];
  } catch {
    return [DASHBOARD_PATH];
  }
}

const getInitialSidebarCollapsed = () =>
  typeof window !== "undefined" && window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";

const readClosedGroups = (): string[] => {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(CLOSED_GROUPS_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
};

/** Up, Down, Home and End move between the sidebar's links, as in a menu; Tab still works. */
const moveNavFocus = (event: ReactKeyboardEvent<HTMLElement>) => {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const stops = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("a[href], button[aria-expanded]:not([disabled])"));
  const at = stops.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0 : event.key === "End" ? stops.length - 1 : at + (event.key === "ArrowDown" ? 1 : -1);
  stops[Math.max(0, Math.min(stops.length - 1, next))]?.focus();
};

/**
 * A sidebar link. `active` is worked out by the parent, so React.memo skips
 * every row but the two whose state changed on a navigation.
 */
/** The key that, with the master key, jumps to a sidebar page: D for the dashboard, then 1 to 9 and 0 down the list. */
const NAV_KEYS = new Map<string, string>([
  [DASHBOARD_PATH, "D"],
  ...NAV_MODULES.slice(0, 10).map((item, index): [string, string] => [item.path, String((index + 1) % 10)]),
]);

const NavLinkItem = memo(function NavLinkItem({
  item,
  active,
  pinned = false,
  pinLimitReached,
  onTogglePin,
}: {
  pinned?: boolean;
  pinLimitReached: boolean;
  onTogglePin: (path: string) => void;
  item: NavItem;
  active: boolean;
}) {
  useLanguage(); // re-render this memo'd item when the language changes
  const label = t(item.label);
  const tile = pinned || item.path === DASHBOARD_PATH;
  // While the master key is held, the page's shortcut shows at the row's end (where the pin button otherwise is).
  const macroLabel = useMacroLabel();
  const macroKey = macroLabel ? NAV_KEYS.get(item.path) : undefined;
  return (
    <div className="group/nav relative min-w-0">
      <Link to={item.path} draggable={false} title={label} aria-current={active ? "page" : undefined}
        className={cn(
          NAV_ITEM_CLASS,
          "relative scroll-my-8",
          // A pinned page is a tile: the same states, its own shape and a hairline at rest.
          tile
            ? "h-16 flex-col justify-center gap-1.5 rounded-lg border-hairline border-border px-0"
            : "group-hover/nav:pr-8 group-focus-within/nav:pr-8",
        )}>
        <span className={cn("flex shrink-0 items-center justify-center", tile ? "size-5 [&_svg]:size-5" : "size-4")}>
          <item.icon aria-hidden="true" className="size-4 shrink-0" />
        </span>
        <span className={tile ? "max-w-full truncate px-1" : "min-w-0 flex-1 truncate"}>{label}</span>
      </Link>
      {macroLabel && macroKey ? (
        <kbd aria-hidden="true" className={cn("kleaf-macro-key pointer-events-none absolute right-1", tile ? "top-1" : "top-1/2 -translate-y-1/2")}>
          {macroLabel(macroKey)}
        </kbd>
      ) : null}
      {/* The pin has no fill of its own: only its glyph changes, so it never shows a second shape inside the row. */}
      {item.path !== DASHBOARD_PATH && <Button variant="transparent" size="icon-sm"
        className={cn("pointer-events-none absolute right-0.5 size-6 text-muted-foreground opacity-0 hover:text-foreground disabled:opacity-0 group-hover/nav:disabled:opacity-50 group-hover/nav:pointer-events-auto group-hover/nav:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 lg:size-6",
          macroKey && "hidden",
          tile ? "top-0.5" : "top-1/2 -translate-y-1/2")}
        disabled={!pinned && pinLimitReached}
        aria-label={`${pinned ? t("Unpin page") : t("Pin page")} · ${label}`}
        onClick={() => onTogglePin(item.path)}>
        <Bookmark weight={pinned ? "fill" : "regular"} />
      </Button>}
    </div>
  );
});

const NavGroupSection = memo(function NavGroupSection({
  group,
  pathname,
  closed,
  onToggle,
  onTogglePin,
  pinLimitReached,
}: {
  onTogglePin: (path: string) => void;
  pinLimitReached: boolean;
  group: NavGroup;
  pathname: string;
  closed: boolean;
  onToggle: (id: string) => void;
}) {
  useLanguage(); // re-render this memo'd section when the language changes
  // A folded group keeps the page you are on in view.
  const items = closed ? group.items.filter((item) => isNavItemActive(pathname, item)) : group.items;
  const listId = `nav-group-${group.id}`;

  return (
    <div data-sidebar-section={group.id} className="flex flex-col">
      {group.label ? (
        <button
          type="button"
          aria-expanded={!closed}
          aria-controls={listId}
          onClick={() => onToggle(group.id)}
          className="group/heading flex h-[1.625rem] items-center justify-between rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {t(group.label)}
          <ChevronDown
            aria-hidden
            className={cn(
              "size-3 opacity-0 transition-[opacity,transform] duration-fast ease-kleaf group-hover/heading:opacity-100 group-focus-visible/heading:opacity-100",
              closed && "-rotate-90 opacity-100",
            )}
          />
        </button>
      ) : null}
      <div id={listId} className="flex flex-col gap-px">
        {items.map((item) => (
          <NavLinkItem
            onTogglePin={onTogglePin}
            pinLimitReached={pinLimitReached}
            key={item.path}
            item={item}
            active={isNavItemActive(pathname, item)}
          />
        ))}
      </div>
    </div>
  );
});

const Layout = ({ children }: LayoutProps) => {
  useLanguage(); // re-render the persistent shell on language change (no refresh)
  const location = useLocation();
  const navigate = useNavigate();
  const pageActions = usePageActions();
  const heading = usePageHeading();
  const { masterKey } = useKeyboardMacro();
  const windowState = useWindowState();
  const trafficLights = hasTrafficLights(desktop, windowState);
  const ownWindowControls = desktop?.windowChrome.controls === "custom";
  const discreet = useDiscreet();
  useEffect(() => (discreet ? blurHiddenAmounts() : undefined), [discreet]);

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  // Collapsed, the sidebar is hidden altogether, not folded to icons.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(getInitialSidebarCollapsed);
  const [closedGroups, setClosedGroups] = useState(readClosedGroups);

  const [sidebarWidth, setSidebarWidth] = useState(() => clampWidth(Number(localStorage.getItem(widthKey)) || 240));
  const [resizing, setResizing] = useState(false);
  const [pins, setPins] = useState(readPins);
  const currentPage = pages.find(page => page.path === location.pathname);
  const detailPage = pages.find(page => isNavItemActive(location.pathname, page));
  const dragPath = useRef<string | null>(null);
  const contextualItem = !currentPage && detailPage ? { ...detailPage, path: location.pathname, label: `${t(detailPage.label)} · ${location.pathname.split("/").pop()}` } : null;
  const togglePin = useCallback((path: string) => setPins(current => {
    if (path === DASHBOARD_PATH) return current;
    if (current.includes(path)) return current.filter(pin => pin !== path);
    return current.length < maxPins ? [...current, path] : current;
  }), []);
  useEffect(() => {
    localStorage.setItem(widthKey, String(sidebarWidth));
  }, [sidebarWidth]);
  useEffect(() => {
    // Record-specific routes belong only to the current unlocked session.
    localStorage.setItem(pinsKey, JSON.stringify(pins.filter(path => pages.some(page => page.path === path))));
  }, [pins]);
  const [previewPins, setPreviewPins] = useState<string[] | null>(null);
  const orderedPins = pins.length === 3 ? [DASHBOARD_PATH, ...pins.filter(path => path !== DASHBOARD_PATH)] : pins;
  const visiblePins = previewPins ?? orderedPins;
  function reordered(path: string, target: string) {
    if (path === target || (pins.length === 3 && [path, target].includes(DASHBOARD_PATH))) return visiblePins;
    const next = [...visiblePins];
    next.splice(visiblePins.indexOf(target), 0, ...next.splice(visiblePins.indexOf(path), 1));
    return next;
  }

  const toggleGroup = useCallback((id: string) => {
    setClosedGroups((current) => {
      const next = current.includes(id) ? current.filter((closed) => closed !== id) : [...current, id];
      window.localStorage.setItem(CLOSED_GROUPS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // `useNavigate`'s identity changes on every navigation (it closes over the
  // location), so the engine reads it through a ref to subscribe only once.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // Backspace toggle/peek state — refs, NOT effect-closure locals: a navigation
  // re-renders Layout, and closure state would be lost if the effect ever
  // re-subscribed mid-gesture.
  const peekOriginRef = useRef<string | null>(null);
  const peekStartedAtRef = useRef(0);

  // Two-page history for the toggle/peek gestures: `prev` is the page visited
  // before the current one (updated on every real navigation).
  const currentPathRef = useRef(location.pathname);
  const prevPathRef = useRef<string | null>(null);
  useEffect(() => {
    if (location.pathname !== currentPathRef.current) {
      prevPathRef.current = currentPathRef.current;
      currentPathRef.current = location.pathname;
    }
  }, [location.pathname]);

  // One button hides and shows the sidebar, and keeps focus while it does.
  const toggleSidebar = useCallback(() => setSidebarCollapsed((current) => !current), []);
  useEffect(() => {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? "1" : "0");
  }, [sidebarCollapsed]);

  // The bell's panel, the notification center. Closing it gives focus back to
  // the bell when focus was inside it. While it is open the root carries
  // data-notifications-open, so the page (on a wide window) and the toasts make room.
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const bellRef = useRef<HTMLButtonElement>(null);
  const centerRef = useRef<HTMLElement>(null);
  const toggleNotifications = useCallback(() => setNotificationsOpen((current) => !current), []);
  const closeNotifications = useCallback(() => {
    setNotificationsOpen(false);
    if (centerRef.current?.contains(document.activeElement)) bellRef.current?.focus();
  }, []);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-notifications-open", notificationsOpen);
    return () => document.documentElement.removeAttribute("data-notifications-open");
  }, [notificationsOpen]);
  useAttentionSync();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }

      const isPlainSlash =
        event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;

      if (!isPlainSlash || commandPaletteOpen) {
        return;
      }

      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          Boolean(target.closest('[contenteditable="true"]')) ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }

      const openDialog = document.querySelector<HTMLElement>(
        '[data-kleaf-dialog-content="true"][data-state="open"]',
      );

      const searchInputs = Array.from(
        (openDialog ?? document).querySelectorAll<HTMLInputElement>(
          'input[data-kleaf-search="true"]',
        ),
      );
      const focusableSearchInput = searchInputs.find((input) => {
        if (input.disabled || input.readOnly) return false;
        const style = window.getComputedStyle(input);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          input.getClientRects().length > 0
        );
      });

      // "/" goes to the search that is showing: a search field already open on the page (it
      // carries its own "/" hint) or in the open dialog. With none showing, on a page, it opens
      // the top bar's search. (A collapsed table search is opened by master + /, SEARCH_CODE.)
      if (!focusableSearchInput) {
        if (!openDialog) {
          event.preventDefault();
          setCommandPaletteOpen(true);
        }
        return;
      }

      event.preventDefault();
      focusableSearchInput.focus();
      focusableSearchInput.select();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [commandPaletteOpen]);

  // ── Keyboard macro actions ─────────────────────────────────────────────
  // While the master modifier is held:
  //   master+1..9,0 → operations pages · master+D → Dashboard
  //   master+letter row → the current page's tabs (Cmd/Ctrl skip Q/W — the
  //   browser owns Cmd+Q and Cmd/Ctrl+W and a page cannot cancel them)
  //   master+Backspace → previous page: tap toggles, hold peeks (release snaps
  //   back). Mapped keys match on `event.code` (macOS Option remaps event.key).
  useEffect(() => {
    // The page-level tab bar on screen (dialogs portal outside the main region,
    // so only real page tabs carry `data-macro-tabs`). Normally one page is
    // mounted; if several, prefer a laid-out (visible) one, else the first.
    const findActiveTabList = () => {
      const lists = Array.from(
        document.querySelectorAll<HTMLElement>("[data-macro-tabs]"),
      );
      return lists.find((list) => list.offsetParent !== null) ?? lists[0] ?? null;
    };
    const switchTab = (index: number) => {
      const list = findActiveTabList();
      const trigger = list
        ? list.querySelectorAll<HTMLElement>(':scope > [role="tab"]')[index]
        : undefined;
      if (trigger && !(trigger as HTMLButtonElement).disabled) {
        // Radix TabsTrigger activates on mousedown (button 0), not a bare click.
        trigger.dispatchEvent(
          new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }),
        );
        return true;
      }
      return false;
    };

    // Backspace toggle/peek: keydown jumps to the previous page immediately; a
    // quick release keeps it (toggle), a long hold snaps back on release (peek).
    const settlePeek = (snapBack: boolean) => {
      const origin = peekOriginRef.current;
      peekOriginRef.current = null;
      if (snapBack && origin) navigateRef.current(origin, { replace: true });
    };

    const handleMacroKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || !hasOnlyMasterModifier(masterKey, event)) {
        return;
      }
      if (isTextEntryElement(event.target) || isModalOpen()) {
        return;
      }

      const navIndex = navIndexFromCode(event.code);
      if (navIndex !== null) {
        const path = NAV_MODULES[navIndex]?.path;
        if (path) {
          event.preventDefault();
          navigateRef.current(path);
        }
        return;
      }

      if (event.code === DASHBOARD_CODE) {
        event.preventDefault();
        navigateRef.current("/dashboard");
        return;
      }

      // master + / opens the current table's search. The field is collapsed
      // (and unfocusable) until then, so we click its trigger rather than
      // trying to focus a hidden input; the toolbar focuses it on open.
      if (event.code === SEARCH_CODE) {
        const trigger = Array.from(
          document.querySelectorAll<HTMLElement>(SEARCH_TRIGGER_SELECTOR),
        ).find((node) => node.getClientRects().length > 0);
        if (trigger) {
          event.preventDefault();
          trigger.click();
        }
        return;
      }

      const tabIndex = tabIndexFromCode(masterKey, event.code);
      if (tabIndex !== null && switchTab(tabIndex)) {
        event.preventDefault();
        return;
      }

      if (event.code === TOGGLE_CODE && !peekOriginRef.current) {
        const prev = prevPathRef.current;
        if (!prev) return;
        event.preventDefault();
        peekOriginRef.current = currentPathRef.current;
        peekStartedAtRef.current = Date.now();
        navigateRef.current(prev, { replace: true });
      }
    };

    const handleMacroKeyUp = (event: KeyboardEvent) => {
      if (event.code !== TOGGLE_CODE || !peekOriginRef.current) return;
      // Held long enough = a peek — snap back; a quick tap commits the toggle.
      settlePeek(Date.now() - peekStartedAtRef.current >= PEEK_HOLD_MS);
    };

    // Focus loss while peeking: the keyup will never arrive — snap back.
    const handleBlur = () => settlePeek(true);

    window.addEventListener("keydown", handleMacroKeyDown);
    window.addEventListener("keyup", handleMacroKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleMacroKeyDown);
      window.removeEventListener("keyup", handleMacroKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [masterKey]);

  // The panel's head pins once the band above the title has scrolled away.
  const panelRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLElement>(null);
  const [stuck, setStuck] = useState(false);
  const updateStuck = useCallback(() => {
    const panel = panelRef.current;
    const head = headRef.current;
    const row = head?.querySelector<HTMLElement>("[data-page-head-row]");
    if (!panel || !head || !row) return;
    setStuck(panel.scrollTop > 0 && panel.scrollTop >= head.offsetHeight - row.offsetHeight);
  }, []);

  // Layout stays mounted across navigation, so the palette is closed by hand,
  // a new page starts at its top, and the sidebar is scrolled to the page you
  // are on if a short window hid it.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    setCommandPaletteOpen(false);
    panelRef.current?.scrollTo?.(0, 0);
    setStuck(false);
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest" });
  }, [location.pathname]);

  const handleSearchOpen = useCallback(() => {
    setCommandPaletteOpen(true);
  }, []);


  return (
    <div
      className="h-dvh overflow-hidden text-foreground"
      style={
        {
          "--sidebar-w": `min(${sidebarWidth}px, 36vw)`,
          "--shell-sidebar-w": sidebarCollapsed ? "var(--panel-inset)" : "var(--sidebar-w)",
          // What sits right of the bell: the bar's padding, or the window buttons (four at 2.875rem).
          "--bell-end": ownWindowControls ? "11.5rem" : "0.5rem",
        } as CSSProperties
      }
    >
      <a
        href="#main"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-2 focus-visible:top-2 focus-visible:z-[60] focus-visible:rounded-md focus-visible:bg-card focus-visible:px-3 focus-visible:py-2 focus-visible:text-sm focus-visible:font-medium focus-visible:shadow-lg"
      >
        {t("Skip to content")}
      </a>

      {/* ── The top bar: the window's title bar, on the canvas ─────────── */}
      {/* Left: the traffic lights' room (macOS), the logo and the sidebar
          toggle, then past the divider the discreet mode switch. Centre: the
          search (the command palette). Right: the agent label beside the
          search, the bell at the far end, then the window buttons on Windows
          and Linux. The bar drags the
          window; its controls take their own clicks. */}
      <div
        data-topbar
        className="kleaf-drag fixed inset-x-0 top-0 z-40 grid h-[var(--titlebar-h)] grid-cols-[1fr_minmax(12rem,min(32rem,calc(100vw-2*(var(--sidebar-w)+3rem))))_1fr] items-center gap-3"
      >
        <div className="flex min-w-0 items-center">
          {/* The bar's left part is the sidebar's top: as wide as the sidebar while it shows, so the
              divider and then the toggle sit just past its edge. */}
          <div
            className={cn(
              "flex shrink-0 items-center pl-2",
              trafficLights && "pl-[5.25rem]",
              // The toggle ends the sidebar's top, just left of the divider.
              sidebarCollapsed ? "gap-1 pr-1" : "w-[var(--sidebar-w)] justify-between pr-1.5",
            )}
          >
            {/* Named by the logo's own text alternative. */}
            <Link to={DASHBOARD_PATH} className="inline-flex min-w-0 items-center rounded-sm px-1">
              <BrandLogo className="h-4" />
            </Link>
            <Button
              variant="quiet"
              size="icon"
              data-sidebar-toggle
              className="shrink-0"
              onClick={toggleSidebar}
              aria-expanded={!sidebarCollapsed}
              aria-controls="kleaf-sidebar"
              aria-label={sidebarCollapsed ? t("Expand sidebar") : t("Collapse sidebar")}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen aria-hidden="true" className="size-4 shrink-0" />
              ) : (
                <PanelLeftClose aria-hidden="true" className="size-4 shrink-0" />
              )}
            </Button>
          </div>
          {/* Past the divider, where the page begins: the discreet mode switch. */}
          {desktop ? (
            <span className={cn("flex shrink-0", !sidebarCollapsed && "ml-1.5")}>
              <DiscreetModeToggle api={desktop} />
            </span>
          ) : null}
        </div>

        <Button
          variant="ghost"
          data-command-center
          className="relative h-8 w-full min-w-0 justify-center gap-2 border-hairline border-border bg-fill-sunken px-2.5 text-muted-foreground hover:bg-fill-hover hover:text-foreground"
          onClick={handleSearchOpen}
          aria-keyshortcuts="/ Control+K Meta+K"
        >
          <Search aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{t("Search")}</span>
          {/* Always shown: "/" opens the search with no master key. Not part of the name: aria-keyshortcuts announces it. */}
          <kbd aria-hidden="true" className="kleaf-key-hint absolute right-2">
            /
          </kbd>
        </Button>

        {/* -ml-1.5 takes the grid gap down to the 6px the discreet switch keeps from the divider. */}
        <div className={cn("-ml-1.5 flex min-w-0 items-center self-stretch", !ownWindowControls && "pr-2")}>
          {/* The agent label starts the bar's right part, beside the search. */}
          {desktop ? <AgentConnectionIndicator api={desktop} /> : null}
          <span className="flex-1" />
          <NotificationBell ref={bellRef} open={notificationsOpen} onClick={toggleNotifications} />
          <WindowControls />
        </div>

        {/* A short upright hairline where the sidebar ends: the bar's left part reads as the sidebar's
            top, and the line goes with the sidebar. */}
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute left-[calc(var(--sidebar-w)-1px)] top-1/2 h-5 w-px -translate-y-1/2 bg-border-strong transition-opacity duration-slow ease-kleaf-in-out",
            sidebarCollapsed && "opacity-0",
          )}
        />
      </div>

      {/* ── Sidebar: on the window's canvas, no fill and no edge ───────── */}
      {/* Hidden, it slides away and then leaves the page and the tab order (visibility). */}
      <aside
        id="kleaf-sidebar"
        data-desktop-sidebar
        data-state={sidebarCollapsed ? "closed" : "open"}
        className={cn(
          "fixed bottom-0 left-0 top-[var(--titlebar-h)] z-30 flex w-[var(--sidebar-w)] flex-col transition-[transform,visibility] duration-slow ease-kleaf-in-out",
          sidebarCollapsed && "invisible -translate-x-full",
        )}
      >
        <div role="separator" aria-label={t("Sidebar width")} aria-orientation="vertical" aria-valuenow={sidebarWidth}
          aria-valuemin={minWidth} aria-valuemax={maxWidth} tabIndex={0}
          className="group/grip absolute inset-y-0 right-0 z-10 flex w-3 translate-x-1/2 cursor-col-resize touch-none items-center justify-center"
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setResizing(true);
          }}
          onPointerMove={event => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) setSidebarWidth(clampWidth(event.clientX));
          }}
          onLostPointerCapture={() => setResizing(false)}
          onKeyDown={event => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            setSidebarWidth(width => event.key === "Home" ? minWidth : event.key === "End" ? maxWidth : clampWidth(width + (event.key === "ArrowRight" ? 8 : -8)));
          }}
        >
          <div aria-hidden className={cn(
            "flex h-10 w-3 flex-col items-center justify-center gap-1 rounded-full bg-secondary text-muted-foreground transition-[opacity,transform,color,background-color] duration-fast motion-reduce:transition-none",
            resizing ? "scale-95 bg-primary text-primary-foreground opacity-100" :
              "opacity-0 group-hover/grip:opacity-100 group-focus-visible/grip:opacity-100 hover:scale-110 hover:bg-accent hover:text-accent-foreground",
          )}>
            {[0, 1, 2].map(dot => <span key={dot} className="size-0.5 rounded-full bg-current" />)}
          </div>
        </div>
        <nav ref={navRef} aria-label={t("Main navigation")} className="min-h-0 flex-1" onKeyDown={moveNavFocus}>
          <VerticalScrollFades className="h-full" viewportClassName="h-full">
            <div className="flex flex-col gap-1.5 px-2 pb-3">
              {pins.length > 0 && <section aria-label={t("Pinned pages")} className="grid gap-1"
                style={{ gridTemplateColumns: `repeat(${Math.min(2, pins.length)}, minmax(0, 1fr))` }}>
                {visiblePins.map((path, index) => {
                  const parent = pages.find(page => isNavItemActive(path, page));
                  const item = pages.find(page => page.path === path) ?? {
                    path, label: `${parent ? t(parent.label) : ""} · ${path.split("/").pop()}`, icon: parent?.icon ?? Bookmark,
                  };
                  return <div key={path} draggable={pins.length > 1 && !(pins.length === 3 && path === DASHBOARD_PATH)}
                    className={cn("min-w-0", pins.length === 3 && path === DASHBOARD_PATH ? "col-span-2" : "cursor-grab active:cursor-grabbing")}
                    onDragStart={event => {
                      dragPath.current = path;
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("application/x-kleaf-pin", "move");
                    }}
                    onDragOver={event => {
                      if (!dragPath.current) return;
                      event.preventDefault();
                      if (dragPath.current !== path) setPreviewPins(reordered(dragPath.current, path));
                    }}
                    onDrop={event => {
                      event.preventDefault();
                      if (dragPath.current && previewPins) setPins(previewPins);
                      setPreviewPins(null);
                      dragPath.current = null;
                    }}
                    onDragEnd={() => { dragPath.current = null; setPreviewPins(null); }}
                    onKeyDown={event => {
                      if (!event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
                      event.preventDefault();
                      const target = visiblePins[index + (event.key === "ArrowLeft" ? -1 : 1)];
                      if (target) setPins(reordered(path, target));
                    }}>
                    <NavLinkItem item={item} pinned pinLimitReached={false} onTogglePin={togglePin}
                      active={isNavItemActive(location.pathname, item)} />
                  </div>;
                })}
              </section>}
              {contextualItem && !pins.includes(contextualItem.path) && <NavLinkItem item={contextualItem} active
                onTogglePin={togglePin} pinLimitReached={pins.length >= maxPins} />}
              {NAV_GROUPS.map(group => ({ ...group, items: group.items.filter(item => !pins.includes(item.path)) })).filter(group => group.items.length).map((group) => (
                <NavGroupSection
                  key={group.id}
                  group={group}
                  pathname={location.pathname}
                  closed={closedGroups.includes(group.id)}
                  onToggle={toggleGroup}
                  onTogglePin={togglePin}
                  pinLimitReached={pins.length >= maxPins}
                />
              ))}
            </div>
          </VerticalScrollFades>
        </nav>

        <div className="flex shrink-0 items-center gap-0.5 p-2 [&>button]:size-[var(--sidebar-row-h)] [&>button]:shrink-0 [&>button]:text-muted-foreground">
          <SidebarUserPopup />
          {desktop ? (
            <Button
              variant="quiet"
              size="icon"
              className="shrink-0"
              aria-label={t("Lock")}
              aria-keyshortcuts="Control+L Meta+L"
              onClick={() => void desktop?.lock()}
            >
              <Lock aria-hidden="true" className="size-4 shrink-0" />
            </Button>
          ) : null}
        </div>
      </aside>

      {/* ── The page panel: its own scroll container ───────────────────── */}
      <div style={resizing ? { transition: "none" } : undefined} className="kleaf-shell-frame h-full pb-[var(--panel-inset)] pl-[var(--shell-sidebar-w)] pt-[var(--titlebar-h)] transition-[padding] duration-slow ease-kleaf-in-out">
        <div
          ref={panelRef}
          data-shell-scroll
          onScroll={updateStuck}
          className="kleaf-shell-panel relative isolate h-full overflow-y-auto rounded-xl border-hairline border-border bg-card"
        >
          {/* The head drags the window; it pins as a slim strip once the band above the title has scrolled away. */}
          <header ref={headRef} data-stuck={stuck ? "" : undefined} className="kleaf-drag kleaf-page-head">
            <div data-page-head-row className="h-[var(--page-strip-h)] shrink-0 px-[var(--layout-pad)]">
              <div className="kleaf-page-head-col">
                <div data-page-head-title className="flex min-w-0 flex-1 items-center">
                  {heading?.breadcrumbs ?? (heading ? <h1 className="kleaf-page-title">{heading.title}</h1> : null)}
                </div>

                {pageActions ? (
                  <div
                    data-page-actions
                    // Every action is one control height, whatever size its page gave it.
                    className="flex shrink-0 items-center gap-2 [&_button]:h-[var(--control-h)] [&_button]:shrink-0 [&_button_svg]:shrink-0"
                  >
                    {pageActions}
                  </div>
                ) : null}
              </div>
            </div>
          </header>

          <main id="main" tabIndex={-1} className="overflow-x-clip px-[var(--layout-pad)] pb-8 pt-6 outline-none">
            {/* Keyed on discreet mode: the page is built again, so no amount formatted before the switch stays on screen and no dialog stays open. */}
            <div key={discreet ? "discreet" : "open"} className="kleaf-shell-content w-full">{children ?? <Outlet />}</div>
          </main>
        </div>
      </div>

      <NotificationCenter ref={centerRef} open={notificationsOpen} onClose={closeNotifications} />

      <CommandPalette open={commandPaletteOpen} onOpenChange={setCommandPaletteOpen} />
    </div>
  );
};

export default Layout;
