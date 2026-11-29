import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";

import BrandLogo from "@/components/BrandLogo";
import CommandPalette from "@/components/CommandPalette";
import { PageImage } from "@/components/PageImage";
import SidebarUserPopup from "@/components/SidebarUserPopup";
import { hasTrafficLights, useWindowState, WindowControls } from "@/components/desktop/WindowControls";
import { AnimatedIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { ChevronDown, Lock, PanelLeftClose, PanelLeftOpen, Search } from "@/components/ui/phosphor-icons";
import { VerticalScrollFades } from "@/components/ui/vertical-scroll-fades";
import { useKeyboardMacro } from "@/context/KeyboardMacroContext";
import { usePageActions, usePageHeading } from "@/context/PageActionsContext";
import { desktop } from "@/lib/desktop";
import { t, useLanguage } from "@/lib/i18n";
import {
  DASHBOARD_CODE,
  DASHBOARD_KEY,
  MAX_NAV_SHORTCUTS,
  PEEK_HOLD_MS,
  SEARCH_CODE,
  SEARCH_TRIGGER_SELECTOR,
  TOGGLE_CODE,
  hasOnlyMasterModifier,
  isModalOpen,
  isTextEntryElement,
  navIndexFromCode,
  navKeyLabelForIndex,
  tabIndexFromCode,
} from "@/lib/keyboard-macros";
import {
  DASHBOARD_PATH,
  NAV_GROUPS,
  NAV_MODULES,
  isNavItemActive,
  pageImageSlug,
  type NavGroup,
  type NavItem,
} from "@/lib/navigation";
import { cn } from "@/lib/utils";

/**
 * The app shell: the sidebar on the window's canvas, and the page in a panel.
 *
 * - The sidebar lists every module, grouped (lib/navigation.ts), so any screen
 *   is one click away. It folds to an icon rail, by the person's choice (the
 *   button beside the logo) or on a window too narrow for it. A group folds to
 *   its heading; folded, it still shows the page you are on.
 * - The panel is the page's own scroll container. Its head carries the page's
 *   title (the h1) or a detail page's breadcrumbs and the page-level actions,
 *   over the page's landscape (PageImage); scrolled, the head pins as a slim
 *   strip. Pages hand title and actions over through `PageHeader` and
 *   `useSetPageActions`.
 * - The window has no native frame: the sidebar's head and the panel's head
 *   drag it, and on Windows and Linux the window buttons sit top-right.
 *
 * Layout sits above the routes (App.tsx), so it stays mounted across
 * navigation. `children` is for tests that render it without a router outlet.
 */
interface LayoutProps {
  children?: ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = "korvin_sidebar_collapsed";
const CLOSED_GROUPS_KEY = "korvin_nav_closed_groups";
/** Below this width the sidebar is always the rail. */
const NARROW_QUERY = "(max-width: 1023px)";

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

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof window.matchMedia === "function" && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** Up, Down, Home and End move between the sidebar's links, as in a menu; Tab still works. */
const moveNavFocus = (event: ReactKeyboardEvent<HTMLElement>) => {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const stops = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"));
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
const NavLinkItem = memo(function NavLinkItem({
  item,
  active,
  rail,
  macroKey,
}: {
  item: NavItem;
  active: boolean;
  rail: boolean;
  /** The key that jumps here, shown in the icon's place while the master key is held. */
  macroKey: string | null;
}) {
  useLanguage(); // re-render this memo'd item when the language changes
  const label = t(item.label);

  return (
    <Link
      to={item.path}
      data-icon-target="true"
      aria-current={active ? "page" : undefined}
      // The rail shows only the icon: the link is named, and the tooltip shows the name.
      aria-label={rail ? label : undefined}
      data-tip={rail ? label : undefined}
      className={cn(
        // 30px rows a pixel apart; the ::before fills the gap, so each link is a 32px target.
        // scroll-my-8: scrolled into view, the current page clears the sidebar's 28px edge fade.
        "relative flex h-[1.875rem] shrink-0 scroll-my-8 items-center rounded-md border text-[0.8125rem] font-medium transition-[background-color,border-color,color] duration-fast ease-korvin before:absolute before:-inset-y-px before:inset-x-0 before:content-['']",
        rail ? "w-9 justify-center" : "min-w-0 gap-2.5 px-2",
        active
          ? "border-border bg-card font-semibold text-foreground shadow-xs"
          : "border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        {macroKey ? (
          <span className="korvin-macro-key" aria-hidden="true">
            {macroKey}
          </span>
        ) : (
          <AnimatedIcon icon={item.icon} className="size-4" />
        )}
      </span>
      {rail ? null : <span className="min-w-0 flex-1 truncate">{label}</span>}
    </Link>
  );
});

const NavGroupSection = memo(function NavGroupSection({
  group,
  pathname,
  rail,
  closed,
  onToggle,
  macroActive,
  macroKeys,
}: {
  group: NavGroup;
  pathname: string;
  rail: boolean;
  closed: boolean;
  onToggle: (id: string) => void;
  macroActive: boolean;
  /** path → shortcut key for the reveal overlay. */
  macroKeys: Map<string, string>;
}) {
  useLanguage(); // re-render this memo'd section when the language changes
  // A folded group keeps the page you are on in view. The rail has no headings to fold by.
  const items = closed && !rail ? group.items.filter((item) => isNavItemActive(pathname, item)) : group.items;
  const listId = `nav-group-${group.id}`;

  return (
    <div data-sidebar-section={group.id} className={cn("flex flex-col", rail && "items-center border-t border-border pt-2 first:border-t-0 first:pt-0")}>
      {group.label && !rail ? (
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
              "size-3 opacity-0 transition-[opacity,transform] duration-fast ease-korvin group-hover/heading:opacity-100 group-focus-visible/heading:opacity-100",
              closed && "-rotate-90 opacity-100",
            )}
          />
        </button>
      ) : null}
      <div id={listId} className={cn("flex flex-col gap-px", rail && "items-center gap-1")}>
        {items.map((item) => (
          <NavLinkItem
            key={item.path}
            item={item}
            active={isNavItemActive(pathname, item)}
            rail={rail}
            macroKey={macroActive ? (macroKeys.get(item.path) ?? null) : null}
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
  const { macroActive, masterKey } = useKeyboardMacro();
  const windowState = useWindowState();
  const trafficLights = hasTrafficLights(desktop, windowState);
  const ownWindowControls = desktop?.windowChrome.controls === "custom";

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(getInitialSidebarCollapsed);
  const [closedGroups, setClosedGroups] = useState(readClosedGroups);
  const narrow = useMediaQuery(NARROW_QUERY);
  const rail = sidebarCollapsed || narrow;

  const toggleGroup = useCallback((id: string) => {
    setClosedGroups((current) => {
      const next = current.includes(id) ? current.filter((closed) => closed !== id) : [...current, id];
      window.localStorage.setItem(CLOSED_GROUPS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // Keyboard macro shortcut map: Dashboard = D (a mnemonic letter, off the
  // QWERTY tab row), and the modules numbered 1..9,0 in sidebar order.
  // `keys` drives the reveal overlay; `modulePaths` is what a number key targets.
  const navMacro = useMemo(() => {
    const modulePaths = NAV_MODULES.map((item) => item.path);
    const keys = new Map<string, string>([[DASHBOARD_PATH, DASHBOARD_KEY]]);
    modulePaths.slice(0, MAX_NAV_SHORTCUTS).forEach((path, index) => {
      const label = navKeyLabelForIndex(index);
      if (label) keys.set(path, label);
    });
    return { keys, modulePaths };
  }, []);

  // Refs so the window-level shortcut engine reads current values without
  // re-subscribing on every route change.
  const modulePathsRef = useRef(navMacro.modulePaths);
  modulePathsRef.current = navMacro.modulePaths;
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

  useEffect(() => {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? "1" : "0");
  }, [sidebarCollapsed]);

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
        '[data-korvin-dialog-content="true"][data-state="open"]',
      );

      const searchInputs = Array.from(
        (openDialog ?? document).querySelectorAll<HTMLInputElement>(
          'input[data-korvin-search="true"]',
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

      // A collapsed table search is NOT opened here — that is the
      // master + / macro (SEARCH_CODE), so a bare "/" keeps only its
      // original meaning: focus an already-visible search field.
      if (!focusableSearchInput) {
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
  // While the MASTER modifier is held (the provider drives the overlays):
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
          new MouseEvent("mousedown", { bubbles: true, button: 0 }),
        );
      }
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
        const path = modulePathsRef.current[navIndex];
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
      if (tabIndex !== null) {
        event.preventDefault();
        switchTab(tabIndex);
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

  const searchKeys = desktop?.windowChrome.platform === "darwin" ? "⌘K" : "Ctrl+K";
  // On macOS the rail is wide enough to hold the traffic lights.
  const sidebarWidth = rail ? (trafficLights ? "5rem" : "var(--sidebar-rail-w)") : "var(--sidebar-w)";
  const imageSlug = pageImageSlug(location.pathname);

  const collapseButton = (
    <Button
      variant="ghost"
      size="icon"
      data-icon-target="true"
      data-sidebar-toggle
      className="shrink-0 text-muted-foreground hover:text-foreground"
      onClick={() => setSidebarCollapsed((current) => !current)}
      // A narrow window keeps the rail whatever the choice.
      disabled={narrow}
      aria-expanded={!rail}
      aria-label={rail ? t("Expand sidebar") : t("Collapse sidebar")}
    >
      <AnimatedIcon icon={rail ? PanelLeftOpen : PanelLeftClose} className="size-4" />
    </Button>
  );

  return (
    <div className="h-dvh overflow-hidden text-foreground" style={{ "--shell-sidebar-w": sidebarWidth } as CSSProperties}>
      <a
        href="#main"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-2 focus-visible:top-2 focus-visible:z-[60] focus-visible:rounded-md focus-visible:bg-card focus-visible:px-3 focus-visible:py-2 focus-visible:text-sm focus-visible:font-medium focus-visible:shadow-lg"
      >
        {t("Skip to content")}
      </a>

      {/* The canvas above the panel drags the window too. */}
      <div aria-hidden="true" className="korvin-drag fixed inset-x-0 top-0 h-[var(--panel-inset)]" />

      {/* ── Sidebar: on the window's canvas, no fill and no edge ───────── */}
      <aside
        data-desktop-sidebar
        data-state={rail ? "rail" : "open"}
        className="fixed inset-y-0 left-0 z-40 flex w-[var(--shell-sidebar-w)] flex-col transition-[width] duration-slow ease-korvin-in-out"
      >
        {/* The head is part of the window's title bar: it drags the window,
            leaves the traffic lights their corner on macOS, and holds the
            sidebar's own fold button (beside the logo, or under it in the rail). */}
        <div
          data-sidebar-section="brand"
          className={cn("korvin-drag flex shrink-0 flex-col", rail ? "items-center pb-2" : "")}
        >
          <div
            className={cn(
              "flex h-[var(--titlebar-h)] w-full items-center",
              rail ? "justify-center" : "gap-2 pl-3.5 pr-2",
              trafficLights && !rail && "pl-[5.25rem]",
            )}
          >
            {trafficLights && rail ? null : (
              // Named by the logo's own text alternative.
              <Link to={DASHBOARD_PATH} className="inline-flex min-w-0 items-center rounded-sm">
                <BrandLogo compact={rail} className={rail ? "size-6" : "h-5"} />
              </Link>
            )}
            {rail ? null : <div className="ml-auto">{collapseButton}</div>}
          </div>
          {rail ? collapseButton : null}
        </div>

        <div className={cn("shrink-0 pb-2", rail ? "flex justify-center" : "px-2")}>
          <Button
            variant="outline"
            data-icon-target="true"
            data-sidebar-search
            className={cn("text-muted-foreground hover:text-foreground", rail ? "w-9 px-0" : "w-full min-w-0 justify-start gap-2.5 px-2")}
            onClick={handleSearchOpen}
            // The rail shows only the icon; open, the visible label names the button.
            aria-label={rail ? t("Search") : undefined}
            tooltip={rail ? t("Search") : undefined}
            aria-keyshortcuts="Control+K Meta+K"
          >
            <AnimatedIcon icon={Search} className="size-4" />
            {rail ? null : (
              <>
                <span className="min-w-0 flex-1 truncate text-left">{t("Search")}</span>
                {/* Not part of the name: aria-keyshortcuts announces it. */}
                <kbd aria-hidden="true" className="rounded border border-border px-1 py-px font-mono text-[0.625rem] font-medium leading-4">
                  {searchKeys}
                </kbd>
              </>
            )}
          </Button>
        </div>

        <nav ref={navRef} aria-label={t("Main navigation")} className="min-h-0 flex-1" onKeyDown={moveNavFocus}>
          <VerticalScrollFades className="h-full" viewportClassName="h-full">
            <div className={cn("flex flex-col pb-3", rail ? "gap-2 px-0" : "gap-1.5 px-2")}>
              {NAV_GROUPS.map((group) => (
                <NavGroupSection
                  key={group.id}
                  group={group}
                  pathname={location.pathname}
                  rail={rail}
                  closed={closedGroups.includes(group.id)}
                  onToggle={toggleGroup}
                  macroActive={macroActive}
                  macroKeys={navMacro.keys}
                />
              ))}
            </div>
          </VerticalScrollFades>
        </nav>

        <div className={cn("flex shrink-0 gap-1 p-2", rail ? "flex-col items-center" : "items-center")}>
          <SidebarUserPopup collapsed={rail} />
          {desktop ? (
            <Button
              variant="ghost"
              size="icon"
              data-icon-target="true"
              className={cn("shrink-0 text-muted-foreground hover:text-foreground", rail && "w-9")}
              aria-label={t("Lock")}
              aria-keyshortcuts="Control+L Meta+L"
              onClick={() => void desktop?.lock()}
            >
              <AnimatedIcon icon={Lock} className="size-4" />
            </Button>
          ) : null}
        </div>
      </aside>

      {/* ── The page panel: its own scroll container ───────────────────── */}
      <div className="h-full py-[var(--panel-inset)] pl-[var(--shell-sidebar-w)] pr-[var(--panel-inset)] transition-[padding] duration-slow ease-korvin-in-out">
        <div
          ref={panelRef}
          data-shell-scroll
          onScroll={updateStuck}
          className="korvin-shell-panel relative isolate h-full overflow-y-auto rounded-xl border border-border bg-card"
        >
          {imageSlug ? <PageImage key={imageSlug} slug={imageSlug} /> : null}

          {/* The head drags the window; it pins as a slim strip once the band above the title has scrolled away. */}
          <header ref={headRef} data-stuck={stuck ? "" : undefined} className="korvin-drag korvin-page-head">
            <div
              data-page-head-row
              className={cn(
                "flex h-[var(--page-strip-h)] shrink-0 items-center gap-3 px-[var(--layout-pad)]",
                // The window buttons sit over the panel's top-right corner.
                ownWindowControls && "pr-[calc(11.5rem-var(--panel-inset))]",
              )}
            >
              <div data-page-head-title className="flex min-w-0 flex-1 items-center">
                {heading?.breadcrumbs ?? (heading ? <h1 className="korvin-page-title">{heading.title}</h1> : null)}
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
          </header>

          <main id="main" tabIndex={-1} className="px-[var(--layout-pad)] pb-8 pt-6 outline-none">
            <div className="korvin-shell-content w-full">{children ?? <Outlet />}</div>
          </main>
        </div>
      </div>

      {/* Windows and Linux: the window buttons, top-right over everything but a modal. */}
      <div className="fixed right-0 top-0 z-30 flex">
        <WindowControls />
      </div>

      <CommandPalette open={commandPaletteOpen} onOpenChange={setCommandPaletteOpen} />
    </div>
  );
};

export default Layout;
