import {
  type ElementType,
  type ReactNode,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Home,
  Menu,
  PanelLeftClose,
  Robot,
  Search,
  X,
} from "@/components/ui/phosphor-icons";

import BrandLogo from "@/components/BrandLogo";
import CommandPalette from "@/components/CommandPalette";
import { NotificationCenter } from "@/components/NotificationCenter";
import OrganizationSwitcher from "@/components/OrganizationSwitcher";
import { useBro } from "@/context/BroContext";
import SidebarUserPopup from "@/components/SidebarUserPopup";
import { Button } from "@/components/ui/button";
import { AnimatedIcon } from "@/components/ui/animated-action-icon";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTrigger,
} from "@/components/ui/sheet";
import { VerticalScrollFades } from "@/components/ui/vertical-scroll-fades";
import { usePageActions } from "@/context/PageActionsContext";
import { usePageBackground } from "@/context/PageBackgroundContext";
import { useKeyboardMacro } from "@/context/KeyboardMacroContext";
import {
  BRO_KEY,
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
  pageTargetFromCode,
  tabIndexFromCode,
} from "@/lib/keyboard-macros";
import { t, useLanguage } from "@/lib/i18n";
import {
  type OperationModuleId,
  usePinnedOperations,
} from "@/lib/operation-pins";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { SECTION_IDENTITY_ICONS } from "@/lib/section-icons";
import { cn } from "@/lib/utils";

/**
 * Layout is hoisted above the route group via React Router's nested-route
 * pattern (see `App.tsx`). Pages render into `<Outlet />`, so the sidebar,
 * navbar, command palette, and notification center stay mounted across
 * navigations — eliminating the unmount/re-mount cost that happened when
 * each page rendered its own `<Layout>`.
 *
 * Page-specific state that used to flow as props is now passed through
 * thin context hooks:
 *   - `usePageActions()` / `useSetPageActions(...)` — navbar action buttons.
 *   - `usePageBackground()` / `useSetPageBackground(...)` — `<main>` accent.
 *
 * The `children` prop is kept as an escape hatch for tests that render
 * `<Layout>...</Layout>` directly without a router-provided `<Outlet />`.
 */
interface LayoutProps {
  children?: ReactNode;
}

type NavItem = {
  path: string;
  operationId?: OperationModuleId;
  aliases?: string[];
  icon: ElementType;
  label: string;
  section: "Core" | "Operations";
  matchStrategy?: "exact" | "branch";
};

const NAV_ITEMS: NavItem[] = [
  { path: "/dashboard", icon: Home, label: "Dashboard", section: "Core" },
  { path: "/bro", icon: Robot, label: "B.R.O. Agent", section: "Core" },
  {
    path: "/operations",
    icon: SECTION_IDENTITY_ICONS.operations,
    label: "Operations",
    section: "Operations",
    matchStrategy: "exact",
  },
  {
    path: "/operations/products-services",
    operationId: "products-services",
    icon: OPERATION_MODULE_ICONS["products-services"],
    label: "Products & Services",
    section: "Operations",
  },
  {
    path: "/operations/inventory",
    operationId: "inventory",
    icon: OPERATION_MODULE_ICONS.inventory,
    label: "Inventory",
    section: "Operations",
  },
  {
    path: "/operations/customers",
    operationId: "customers",
    icon: OPERATION_MODULE_ICONS.customers,
    label: "Customers",
    section: "Operations",
  },
  {
    path: "/operations/personnel",
    operationId: "personnel",
    icon: OPERATION_MODULE_ICONS.personnel,
    label: "Working Personnel",
    section: "Operations",
  },
  {
    path: "/operations/locations",
    operationId: "locations",
    icon: OPERATION_MODULE_ICONS.locations,
    label: "Locations",
    section: "Operations",
  },
  {
    path: "/operations/sales",
    operationId: "sales",
    icon: OPERATION_MODULE_ICONS.sales,
    label: "Sales",
    section: "Operations",
  },
  {
    path: "/operations/quotes",
    operationId: "quotes",
    icon: OPERATION_MODULE_ICONS.quotes,
    label: "Quotes",
    section: "Operations",
  },
  {
    path: "/operations/crm",
    operationId: "crm",
    icon: OPERATION_MODULE_ICONS.crm,
    label: "CRM",
    section: "Operations",
  },
  {
    path: "/operations/invoicing",
    operationId: "invoicing",
    icon: OPERATION_MODULE_ICONS.invoicing,
    label: "Invoicing",
    section: "Operations",
  },
  {
    path: "/operations/suppliers-orders",
    operationId: "suppliers-orders",
    aliases: [
      "/operations/procurement",
      "/operations/suppliers-orders",
      "/operations/suppliers",
      "/operations/purchase-orders",
    ],
    icon: OPERATION_MODULE_ICONS["suppliers-orders"],
    label: "Suppliers & Orders",
    section: "Operations",
  },
  {
    path: "/operations/register-closure",
    operationId: "register-closure",
    icon: OPERATION_MODULE_ICONS["register-closure"],
    label: "Register Closure",
    section: "Operations",
  },
  {
    path: "/operations/accommodation",
    operationId: "accommodation",
    icon: OPERATION_MODULE_ICONS.accommodation,
    label: "Accommodation",
    section: "Operations",
  },
  {
    path: "/operations/vehicles",
    operationId: "vehicles",
    icon: OPERATION_MODULE_ICONS.vehicles,
    label: "Vehicles",
    section: "Operations",
  },
  {
    path: "/operations/appointments",
    operationId: "appointments",
    icon: OPERATION_MODULE_ICONS.appointments,
    label: "Appointments",
    section: "Operations",
  },
  {
    path: "/operations/calendar",
    operationId: "calendar",
    icon: OPERATION_MODULE_ICONS.calendar,
    label: "Calendar",
    section: "Operations",
  },
  {
    path: "/operations/reports",
    operationId: "reports",
    icon: OPERATION_MODULE_ICONS.reports,
    label: "Reports",
    section: "Operations",
  },
  {
    path: "/operations/history",
    operationId: "history",
    icon: OPERATION_MODULE_ICONS.history,
    label: "History",
    section: "Operations",
  },
];

const SIDEBAR_COLLAPSED_KEY = "korvin_sidebar_collapsed";

const getInitialSidebarCollapsed = () => {
  if (typeof window === "undefined") {
    return false;
  }

  return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
};

const isPathMatch = (pathname: string, path: string) => {
  return pathname === path || pathname.startsWith(`${path}/`);
};

const isExactPathMatch = (pathname: string, path: string) => {
  return pathname === path || pathname === `${path}/`;
};

const isPathActive = (
  pathname: string,
  navPath: string,
  aliases: string[] = [],
  matchStrategy: "exact" | "branch" = "branch",
) => {
  const matcher = matchStrategy === "exact" ? isExactPathMatch : isPathMatch;

  return (
    matcher(pathname, navPath) ||
    aliases.some((aliasPath) => matcher(pathname, aliasPath))
  );
};

/**
 * Stable inline Brand component. Hoisted out of `Layout` so it isn't
 * re-declared (as a fresh component type) on every Layout render — that would
 * force React to remount its subtree.
 */
const Brand = memo(function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/dashboard" className="inline-flex items-center gap-2">
      <BrandLogo compact={compact} />
    </Link>
  );
});

/**
 * Sidebar nav row. `active` is computed once in the parent against the current
 * pathname and passed in, so React.memo can skip re-rendering rows whose
 * active flag (and compact state) didn't change. On a route change only the
 * previously-active row and the newly-active row need to re-render.
 */
const NavLinkItem = memo(function NavLinkItem({
  item,
  active,
  compact,
  macroActive,
  macroKey,
}: {
  item: NavItem;
  active: boolean;
  compact: boolean;
  /** True while the master key is held — reveals the shortcut number. */
  macroActive: boolean;
  /** The number key (1..9,0) that jumps to this page, or null if unmapped. */
  macroKey: string | null;
}) {
  useLanguage(); // re-render this memo'd item when the language changes
  const showMacroKey = macroActive && Boolean(macroKey);

  return (
    <Link
      to={item.path}
      data-icon-target="true"
      className={cn(
        "rounded-md border text-sm font-medium transition-[border-color,color] duration-fast ease-korvin",
        compact
          ? "inline-flex h-10 w-10 items-center justify-center"
          : "flex h-10 w-full min-w-0 items-center justify-start gap-2.5 overflow-hidden px-3 text-left",
        active
          ? "border-border-strong bg-secondary text-foreground"
          : "border-transparent text-muted-foreground hover:border-border hover:bg-secondary hover:text-foreground",
      )}
      title={t(item.label)}
    >
      <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
        {/* While the master key is held the shortcut number replaces the icon. */}
        {showMacroKey ? (
          <span className="korvin-macro-key" aria-hidden="true">
            {macroKey}
          </span>
        ) : (
          <AnimatedIcon icon={item.icon} className="h-5 w-5" />
        )}
      </span>
      {!compact ? (
        <span className="min-w-0 flex-1 truncate">{t(item.label)}</span>
      ) : null}
    </Link>
  );
});

const SidebarSection = memo(function SidebarSection({
  label,
  items,
  pathname,
  compact,
  emptyMessage,
  macroActive,
  macroKeys,
}: {
  label?: string;
  items: NavItem[];
  pathname: string;
  compact: boolean;
  emptyMessage?: string;
  macroActive: boolean;
  /** path → shortcut number for the reveal overlay. */
  macroKeys: Map<string, string>;
}) {
  useLanguage(); // re-render this memo'd section when the language changes
  return (
    <div
      className={cn(
        "flex flex-col transition-[gap] duration-300 ease-out",
        compact ? "items-center gap-2" : "gap-2",
      )}
    >
      {!compact && label ? (
        <p className="px-2 text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          {t(label)}
        </p>
      ) : null}
      <div
        className={cn(
          "grid transition-[gap] duration-300 ease-out",
          compact ? "justify-items-center gap-2" : "gap-2",
        )}
      >
        {items.map((item) => (
          <NavLinkItem
            key={item.path}
            item={item}
            active={isPathActive(
              pathname,
              item.path,
              item.aliases,
              item.matchStrategy,
            )}
            compact={compact}
            macroActive={macroActive}
            macroKey={macroKeys.get(item.path) ?? null}
          />
        ))}
        {!compact && emptyMessage ? (
          <p className="rounded-md border border-dashed border-border bg-secondary/25 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            {t(emptyMessage)}
          </p>
        ) : null}
      </div>
    </div>
  );
});

const Layout = ({ children }: LayoutProps) => {
  useLanguage(); // re-render the persistent shell on language change (no refresh)
  const location = useLocation();
  const navigate = useNavigate();
  const pageActions = usePageActions();
  const pageBackground = usePageBackground();
  const { pinnedOperationSet } = usePinnedOperations();
  const { macroActive, masterKey } = useKeyboardMacro();

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notificationCenterOpen, setNotificationCenterOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    getInitialSidebarCollapsed,
  );
  // B.R.O. is a full page (route /bro) reached from the left sidebar; its nav
  // item only shows once the server confirms the agent is enabled.
  const { enabled: broEnabled } = useBro();

  const backgroundClassName = pageBackground?.className ?? undefined;
  const backgroundGradient = pageBackground?.gradient ?? undefined;
  const backgroundImage = pageBackground?.image ?? undefined;

  const mainBackgroundStyle = useMemo(
    () =>
      backgroundImage || backgroundGradient
        ? {
            backgroundImage: backgroundImage
              ? `url('${backgroundImage}')`
              : backgroundGradient,
            backgroundPosition: backgroundImage ? "center" : "left top",
            backgroundSize: backgroundImage ? "cover" : undefined,
            backgroundRepeat: "no-repeat",
          }
        : undefined,
    [backgroundGradient, backgroundImage],
  );

  const groupedNav = useMemo(() => {
    const operationItems = NAV_ITEMS.filter(
      (item) => item.section === "Operations",
    );
    const hasPinnedOperationModules = operationItems.some(
      (item) => item.operationId && pinnedOperationSet.has(item.operationId),
    );

    return {
      // The B.R.O. entry only appears once the server confirms the agent is on.
      Core: NAV_ITEMS.filter(
        (item) => item.section === "Core" && (item.path !== "/bro" || broEnabled),
      ),
      Operations: operationItems.filter(
        (item) => !item.operationId || pinnedOperationSet.has(item.operationId),
      ),
      hasPinnedOperationModules,
    };
  }, [pinnedOperationSet, broEnabled]);

  // Keyboard macro shortcut map: Dashboard = D, B.R.O. = B (mnemonic letters, off
  // the QWERTY tab row), and the operations MODULES numbered 1..9,0 top-to-bottom
  // — numbering starts at the first module, skipping the "All Operations" landing.
  // `keys` drives the reveal overlay; `modulePaths` is what a number key targets.
  const navMacro = useMemo(() => {
    const modulePaths = groupedNav.Operations.filter(
      (item) => item.operationId,
    ).map((item) => item.path);

    const keys = new Map<string, string>();
    keys.set("/dashboard", DASHBOARD_KEY);
    if (broEnabled) {
      keys.set("/bro", BRO_KEY);
    }
    modulePaths.forEach((path, index) => {
      const label = navKeyLabelForIndex(index);
      // Only the first MAX_NAV_SHORTCUTS modules get a number; the rest stay bare.
      if (label && index < MAX_NAV_SHORTCUTS && !keys.has(path)) {
        keys.set(path, label);
      }
    });
    return { keys, modulePaths };
  }, [groupedNav, broEnabled]);

  // Refs so the window-level shortcut engine reads current values without
  // re-subscribing on every pin/route change.
  const modulePathsRef = useRef(navMacro.modulePaths);
  modulePathsRef.current = navMacro.modulePaths;
  const broEnabledRef = useRef(broEnabled);
  broEnabledRef.current = broEnabled;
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
  //   master+1..9,0 → operations pages · master+D/B → Dashboard/B.R.O.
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

      const pageTarget = pageTargetFromCode(event.code);
      if (pageTarget) {
        event.preventDefault();
        if (pageTarget === "dashboard") navigateRef.current("/dashboard");
        else if (broEnabledRef.current) navigateRef.current("/bro");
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

  // Auto-close transient overlays when the route changes. Layout no longer
  // unmounts on navigation (it's hoisted above the routes), so we have to
  // explicitly drop the open state of anything that used to close as a
  // side-effect of the old per-page Layout teardown.
  useEffect(() => {
    setMobileOpen(false);
    setCommandPaletteOpen(false);
    setNotificationCenterOpen(false);
  }, [location.pathname]);

  const handleNotificationOpen = useCallback(() => {
    setMobileOpen(false);
    setNotificationCenterOpen(true);
  }, []);

  const handleSearchOpen = useCallback(() => {
    setCommandPaletteOpen(true);
  }, []);

  const handleSearchOpenFromMobile = useCallback(() => {
    setMobileOpen(false);
    setCommandPaletteOpen(true);
  }, []);

  return (
    <div className="min-h-screen text-foreground">
      {/* ── Desktop sidebar ───────────────────────────────────────── */}
      <aside
        data-desktop-sidebar
        className={cn(
          "fixed inset-y-0 left-0 z-40 hidden gap-3 border-r border-border bg-sidebar/95 py-3 backdrop-blur transition-[width,padding] duration-300 ease-out lg:flex lg:flex-col",
          // Collapsed, the 64px width is a BORDER box: it includes the 1px
          // border-r, so 12px side padding would leave only 39px for the 40px
          // icon buttons and the nav would overflow horizontally by 1px. 11px
          // gives them 41px while keeping the outer width at 64px, so the
          // content offset (lg:pl-16) still lines up.
          sidebarCollapsed ? "w-16 px-[11px]" : "w-[17.75rem] px-3",
        )}
      >
        <div
          data-sidebar-section="brand"
          className={cn(
            "transition-all duration-300 ease-out",
            sidebarCollapsed
              ? "flex flex-col items-center gap-3"
              : "flex items-center justify-between",
          )}
        >
          <Brand compact={sidebarCollapsed} />
          <Button
            variant="ghost"
            data-icon-target="true"
            className="h-10 w-10 shrink-0 rounded-md px-0"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            aria-label={
              sidebarCollapsed ? t("Expand sidebar") : t("Collapse sidebar")
            }
          >
            <AnimatedIcon icon={PanelLeftClose} className="h-5 w-5" />
          </Button>
        </div>

        <VerticalScrollFades
          className="flex-1"
          viewportClassName="h-full"
          surface="sidebar"
        >
          <div
            className="flex flex-col gap-3"
          >
            <div
              data-sidebar-section="core"
              className={cn(
                "flex flex-col gap-2",
                sidebarCollapsed && "items-center",
              )}
            >
              <Button
                variant="outline"
                data-icon-target="true"
                data-sidebar-search
                className={cn(
                  "h-10 rounded-md transition-[width,padding,border-color,color,box-shadow] duration-300 ease-out",
                  sidebarCollapsed
                    ? "flex w-10 items-center justify-center px-0"
                    : "w-full min-w-0 justify-start gap-2.5 px-3 text-left",
                )}
                onClick={handleSearchOpen}
                aria-label={t("Search")}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                  <AnimatedIcon icon={Search} className="h-5 w-5" />
                </span>
                {!sidebarCollapsed ? (
                  <span className="min-w-0 flex-1 truncate">
                    {t("Search")}
                  </span>
                ) : null}
                {!sidebarCollapsed ? (
                  <kbd className="rounded border border-border px-1.5 py-0.5 text-[0.64rem]">
                    Ctrl+K
                  </kbd>
                ) : null}
              </Button>
              <SidebarSection
                items={groupedNav.Core}
                pathname={location.pathname}
                compact={sidebarCollapsed}
                macroActive={macroActive}
                macroKeys={navMacro.keys}
              />
            </div>
            <div data-sidebar-section="operations">
              <SidebarSection
                label="Operations"
                items={groupedNav.Operations}
                pathname={location.pathname}
                compact={sidebarCollapsed}
                macroActive={macroActive}
                macroKeys={navMacro.keys}
                emptyMessage={
                  groupedNav.hasPinnedOperationModules
                    ? undefined
                    : "Star operations to pin them here."
                }
              />
            </div>
          </div>
        </VerticalScrollFades>

        <div
          className={cn(
            "border-t border-border pt-3 transition-all duration-300 ease-out",
            sidebarCollapsed ? "flex flex-col items-center gap-2" : "space-y-2",
          )}
        >
          <SidebarUserPopup
            collapsed={sidebarCollapsed}
            onNotificationOpen={handleNotificationOpen}
          />
        </div>
      </aside>

      <div
        className={cn(
          "min-h-screen transition-[margin,padding] duration-300 ease-out lg:pl-[17.75rem]",
          sidebarCollapsed && "lg:pl-16",
        )}
      >
        {/* ── Navbar ────────────────────────────────────────────────── */}
        <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur">
          <div className="flex w-full items-center justify-between gap-2 px-[var(--layout-pad)] py-3 sm:gap-3 lg:pl-3">
            {/* Left: mobile menu + store info */}
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 shrink-0 lg:hidden"
                    aria-label={t("Open menu")}
                  >
                    <Menu className="h-4 w-4" />
                  </Button>
                </SheetTrigger>
                {/* ── Mobile sidebar ──────────────────────────────────── */}
                <SheetContent
                  side="left"
                  className="max-sm:h-dvh max-sm:w-screen max-w-none border-0 p-0 shadow-none sm:w-[min(100vw-1rem,22rem)] sm:border-r sm:border-border"
                >
                  <div className="flex h-full flex-col">
                    <div className="space-y-3 px-4 pb-2 pt-4">
                      <div className="flex items-center justify-between gap-3">
                        <Brand />
                        <SheetClose asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 shrink-0"
                            aria-label={t("Close menu")}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </SheetClose>
                      </div>
                      <Button
                        variant="outline"
                        data-icon-target="true"
                        className="h-10 w-full min-w-0 justify-start gap-2.5 px-3 text-left"
                        onClick={handleSearchOpenFromMobile}
                        aria-label={t("Search")}
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                          <AnimatedIcon icon={Search} className="h-5 w-5" />
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {t("Search")}
                        </span>
                        <kbd className="hidden rounded border border-border px-1.5 py-0.5 text-[0.64rem] sm:inline-flex">
                          Ctrl+K
                        </kbd>
                      </Button>
                    </div>
                    <VerticalScrollFades
                      className="flex-1"
                      viewportClassName="h-full px-4 py-4"
                    >
                      <div className="space-y-4">
                        <SidebarSection
                          items={groupedNav.Core}
                          pathname={location.pathname}
                          compact={false}
                          macroActive={macroActive}
                          macroKeys={navMacro.keys}
                        />
                        <SidebarSection
                          label="Operations"
                          items={groupedNav.Operations}
                          pathname={location.pathname}
                          compact={false}
                          macroActive={macroActive}
                          macroKeys={navMacro.keys}
                          emptyMessage={
                            groupedNav.hasPinnedOperationModules
                              ? undefined
                              : "Star operations to pin them here."
                          }
                        />
                      </div>
                    </VerticalScrollFades>
                    <div className="space-y-2 border-t border-border p-4 pt-3">
                      <SidebarUserPopup
                        collapsed={false}
                        onNotificationOpen={handleNotificationOpen}
                      />
                    </div>
                  </div>
                </SheetContent>
              </Sheet>

              <div className="flex min-w-0 flex-1 overflow-hidden">
                <OrganizationSwitcher />
              </div>
            </div>

            {/* Right: page-level actions */}
            <div className="flex shrink-0 items-center gap-2">
              {pageActions ? (
                <div
                  className={cn(
                    "flex shrink-0 items-center gap-2",
                    "[&_button]:shrink-0 [&_button_svg]:shrink-0",
                    "[&_button]:h-10",
                    "[&>div]:shrink-0 max-sm:[&>div]:flex-nowrap",
                    "max-sm:[&_button]:w-10 max-sm:[&_button]:min-w-10",
                    "max-sm:[&_button]:gap-0 max-sm:[&_button]:overflow-hidden max-sm:[&_button]:px-0 max-sm:[&_button]:text-[0]",
                  )}
                >
                  {pageActions}
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main
          className={cn("korvin-shell-main flex-1", backgroundClassName)}
          style={mainBackgroundStyle}
        >
          <div className="mx-auto flex w-full max-w-[1700px] px-[var(--layout-pad)] py-6">
            <div className="korvin-shell-content w-full">{children ?? <Outlet />}</div>
          </div>
        </main>
      </div>

      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
      />
      <NotificationCenter
        open={notificationCenterOpen}
        onOpenChange={setNotificationCenterOpen}
      />
    </div>
  );
};

export default Layout;
