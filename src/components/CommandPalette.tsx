import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, type CSSProperties } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { VerticalScrollFades } from "@/components/ui/vertical-scroll-fades";
import { EmptyState } from "@/components/ui/state";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  Search,
  Home,
  BuildingApartment,
  CalendarGlyph,
  CashRegister,
  Car,
  FileText,
  Settings,
  Users,
  User,
  Invoice,
  TrendingUp,
  Building2,
  ShoppingCart,
  Package,
  Plus,
  Tag,
  MapPin,
  Warehouse,
} from "@/components/ui/phosphor-icons";
import { useNavigate } from "react-router-dom";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import type {
  ConvexCustomerRow,
  InventoryItem,
  InventorySupplier,
  StoreCatalogItem,
} from "@/lib/storage";
import type { VehicleRecord } from "@/lib/vehicles-storage";

interface CommandAction {
  id: string;
  title: string;
  description?: string;
  icon: React.ElementType;
  category: string;
  keywords: string[];
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Stable args object so the entity-search queries keep a stable TanStack key.
const EMPTY_ARGS = {};
// Cap results per entity section so the list stays scannable.
const ENTITY_RESULT_LIMIT = 5;

const optionId = (index: number) => `command-palette-option-${index}`;

/** A key in the footer's hints: decoration beside its meaning, so hidden from assistive tech. */
const Kbd = ({ children }: { children: React.ReactNode }) => (
  <kbd
    aria-hidden="true"
    className="rounded border border-border px-1 py-px font-mono text-[0.625rem] font-medium leading-4"
  >
    {children}
  </kbd>
);

const CommandPalette = ({ open, onOpenChange }: CommandPaletteProps) => {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  // Like VS Code's command centre: the palette opens ON the top bar's search, its field
  // exactly where the search was, and the results drop below it.
  // shortcut: measured once per opening; a window resized while it is open keeps the old spot.
  const [anchor, setAnchor] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const field = document.querySelector<HTMLElement>("[data-command-center]");
    const bar = field?.offsetParent;
    // The button's resting box (offset*), not its rect: a press scales it, and the palette must
    // land on the button as it looks idle.
    setAnchor(
      field && bar instanceof HTMLElement
        ? {
            top: bar.getBoundingClientRect().top + field.offsetTop,
            left: bar.getBoundingClientRect().left + field.offsetLeft,
            width: field.offsetWidth,
            height: field.offsetHeight,
          }
        : null,
    );
  }, [open]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const commandRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // ── Entity search (server data via the TanStack cache) ─────────────
  // Only fetch while the palette is open and the user typed 2+ characters;
  // these lists are usually already cached from page visits.
  const trimmedSearch = search.trim();
  const entitySearchEnabled =
    open && trimmedSearch.length >= 2;

  const { data: customerRows } = useRpcQuery<ConvexCustomerRow[]>(
    api.customers.listCustomers,
    EMPTY_ARGS,
    { enabled: entitySearchEnabled },
  );
  const { data: inventoryRows } = useRpcQuery<InventoryItem[]>(
    api.inventory.listInventoryItems,
    EMPTY_ARGS,
    { enabled: entitySearchEnabled },
  );
  const { data: supplierRows } = useRpcQuery<InventorySupplier[]>(
    api.inventory.listInventorySuppliers,
    EMPTY_ARGS,
    { enabled: entitySearchEnabled },
  );
  const { data: catalogRows } = useRpcQuery<StoreCatalogItem[]>(
    api.catalog.listCatalogItems,
    EMPTY_ARGS,
    { enabled: entitySearchEnabled },
  );
  const { data: vehicleRows } = useRpcQuery<VehicleRecord[]>(
    api.vehicles.listVehicles,
    EMPTY_ARGS,
    { enabled: entitySearchEnabled },
  );

  // Recent searches live in memory only: they can name customers, and browser
  // storage is unencrypted on disk and shared by every business file. Locking
  // or switching the file unmounts the app, which forgets them.
  useEffect(() => {
    try {
      localStorage.removeItem("commandPaletteRecent"); // what earlier versions kept
    } catch {
      // Storage can be unavailable; then nothing was kept there either.
    }
  }, []);

  const saveRecentSearch = useCallback((searchTerm: string) => {
    if (!searchTerm.trim()) return;
    setRecentSearches((current) => [searchTerm, ...current.filter((s) => s !== searchTerm)].slice(0, 5));
  }, []);

  // Define all available commands
  const commands: CommandAction[] = useMemo(
    () => [
      // Navigation - Only sidebar pages
      {
        id: "nav-dashboard",
        title: t("Dashboard"),
        description: t("View overview and statistics"),
        icon: Home,
        category: t("Navigation"),
        keywords: ["dashboard", "home", "overview", "stats"],
        action: () => {
          navigate("/dashboard");
          onOpenChange(false);
        },
      },
      {
        id: "nav-bills",
        title: t("Expenses"),
        description: t("Manage expenses and bills"),
        icon: FileText,
        category: t("Navigation"),
        keywords: ["bills", "expenses", "costs"],
        action: () => {
          navigate("/operations/suppliers-orders?tab=bills");
          onOpenChange(false);
        },
      },
      {
        id: "nav-store-data",
        title: t("Register Closure"),
        description: t("Track sales and revenue"),
        icon: TrendingUp,
        category: t("Navigation"),
        keywords: ["store", "sales", "revenue", "income", "core"],
        action: () => {
          navigate("/operations/register-closure");
          onOpenChange(false);
        },
      },
      {
        id: "nav-inventory",
        title: t("Inventory"),
        description: t("Manage inventory items"),
        icon: Warehouse,
        category: t("Navigation"),
        keywords: ["inventory", "stock", "items", "products"],
        action: () => {
          navigate("/operations/inventory");
          onOpenChange(false);
        },
      },
      {
        id: "nav-locations",
        title: t("Locations"),
        description: t("Warehouses, stores and business sites"),
        icon: MapPin,
        category: t("Navigation"),
        keywords: ["locations", "warehouse", "store", "site", "branch"],
        action: () => {
          navigate("/operations/locations");
          onOpenChange(false);
        },
      },
      {
        id: "nav-customers",
        title: t("Customers"),
        description: t("Manage customer information"),
        icon: Users,
        category: t("Navigation"),
        keywords: ["customers", "clients", "contacts"],
        action: () => {
          navigate("/operations/customers");
          onOpenChange(false);
        },
      },
      {
        id: "nav-sales-service",
        title: t("Sales"),
        description: t("Track and analyze customer sales transactions"),
        icon: ShoppingCart,
        category: t("Navigation"),
        keywords: ["sales", "operations", "revenue", "pos"],
        action: () => {
          navigate("/operations/sales");
          onOpenChange(false);
        },
      },
      {
        id: "nav-quotes",
        title: t("Quotes"),
        description: t("Prepare price offers and convert them into sales"),
        icon: Invoice,
        category: t("Navigation"),
        keywords: ["quote", "quotes", "offer", "proposal", "προσφορά", "operations"],
        action: () => {
          navigate("/operations/quotes");
          onOpenChange(false);
        },
      },
      {
        id: "nav-crm",
        title: t("CRM"),
        description: t("Track sales leads through the pipeline"),
        icon: Users,
        category: t("Navigation"),
        keywords: ["crm", "lead", "leads", "pipeline", "ευκαιρία", "operations"],
        action: () => {
          navigate("/operations/crm");
          onOpenChange(false);
        },
      },
      {
        id: "nav-invoicing",
        title: t("Invoicing"),
        description: t("Preview and download generated invoice documents"),
        icon: Invoice,
        category: t("Navigation"),
        keywords: ["invoices", "invoice", "pdf", "billing", "operations"],
        action: () => {
          navigate("/operations/invoicing");
          onOpenChange(false);
        },
      },
      {
        id: "nav-suppliers-orders",
        title: t("Suppliers & Orders"),
        description: t("Manage suppliers and purchase orders"),
        icon: Building2,
        category: t("Navigation"),
        keywords: ["suppliers", "vendors", "orders", "purchase"],
        action: () => {
          navigate("/operations/suppliers-orders");
          onOpenChange(false);
        },
      },
      {
        id: "nav-register-closure",
        title: t("Register Closure"),
        description: t("Daily register reconciliation"),
        icon: CashRegister,
        category: t("Navigation"),
        keywords: ["register", "closure", "cash", "reconciliation", "daily"],
        action: () => {
          navigate("/operations/register-closure");
          onOpenChange(false);
        },
      },
      {
        id: "nav-accommodation",
        title: t("Accommodation"),
        description: t("Manage accommodation bookings"),
        icon: BuildingApartment,
        category: t("Navigation"),
        keywords: ["accommodation", "bookings", "reservations", "hotel"],
        action: () => {
          navigate("/operations/accommodation");
          onOpenChange(false);
        },
      },
      {
        id: "nav-calendar",
        title: t("Calendar"),
        description: t("Plan and review operational dates across every module"),
        icon: CalendarGlyph,
        category: t("Navigation"),
        keywords: ["calendar", "schedule", "events", "timeline", "operations"],
        action: () => {
          navigate("/operations/calendar");
          onOpenChange(false);
        },
      },
      {
        id: "nav-appointments",
        title: t("Appointments"),
        description: t(
          "Schedule service appointments and configure appointment sale prompts",
        ),
        icon: CalendarGlyph,
        category: t("Navigation"),
        keywords: [
          "appointments",
          "schedule",
          "service",
          "potential sales",
          "operations",
        ],
        action: () => {
          navigate("/operations/appointments");
          onOpenChange(false);
        },
      },

      // Quick Actions - Match button labels on pages
      {
        id: "action-add-sale",
        title: t("Add Sale"),
        description: t("Record a new sale"),
        icon: Plus,
        category: t("Quick Actions"),
        keywords: ["add", "new", "sale", "income", "create"],
        action: () => {
          onOpenChange(false);
          navigate("/operations/register-closure");
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent("korvin:add-sale"));
          }, 150);
        },
      },
      {
        id: "action-add-bill",
        title: t("Add Bill"),
        description: t("Record a new expense"),
        icon: Plus,
        category: t("Quick Actions"),
        keywords: ["add", "new", "bill", "expense", "create"],
        action: () => {
          onOpenChange(false);
          navigate("/operations/suppliers-orders?tab=bills");
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent("korvin:add-bill"));
          }, 150);
        },
      },
      {
        id: "action-add-supplier",
        title: t("Add Supplier"),
        description: t("Add a new supplier"),
        icon: Plus,
        category: t("Quick Actions"),
        keywords: ["add", "new", "supplier", "vendor", "create"],
        action: () => {
          onOpenChange(false);
          navigate("/operations/suppliers-orders");
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent("korvin:add-supplier"));
          }, 150);
        },
      },
      {
        id: "action-new-order",
        title: t("New Order"),
        description: t("Create a new purchase order"),
        icon: Plus,
        category: t("Quick Actions"),
        keywords: ["add", "new", "purchase", "order", "po", "create"],
        action: () => {
          onOpenChange(false);
          navigate("/operations/suppliers-orders");
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent("korvin:add-purchase-order"));
          }, 150);
        },
      },
      {
        id: "action-add-item",
        title: t("Add Item"),
        description: t("Add a new inventory item"),
        icon: Plus,
        category: t("Quick Actions"),
        keywords: ["add", "new", "inventory", "item", "stock", "create"],
        action: () => {
          onOpenChange(false);
          navigate("/operations/inventory");
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent("korvin:add-inventory-item"));
          }, 150);
        },
      },
      {
        id: "action-add-booking",
        title: t("Add Booking"),
        description: t("Create a new booking"),
        icon: Plus,
        category: t("Quick Actions"),
        keywords: ["add", "new", "booking", "reservation", "create"],
        action: () => {
          onOpenChange(false);
          navigate("/operations/accommodation");
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent("korvin:add-booking"));
          }, 150);
        },
      },
    ],
    [navigate, onOpenChange],
  );

  // Entity search results, grouped per business record type. Already matched
  // against the search term, so they bypass the navigation-command filter.
  const entityCommands = useMemo<CommandAction[]>(() => {
    if (!entitySearchEnabled) return [];

    const query = trimmedSearch.toLowerCase();
    const matches = (...fields: Array<string | null | undefined>) =>
      fields.some((field) => (field ?? "").toLowerCase().includes(query));
    const goTo = (path: string) => () => {
      navigate(path);
      onOpenChange(false);
    };
    const results: CommandAction[] = [];

    (customerRows ?? [])
      .filter((row) =>
        matches(row.fullName, row.companyName, row.publicId, row.phone, row.email),
      )
      .slice(0, ENTITY_RESULT_LIMIT)
      .forEach((row) => {
        results.push({
          id: `entity-customer-${row.publicId}`,
          title: row.fullName || row.companyName || row.publicId,
          description:
            [row.phone, row.email].filter(Boolean).join(" · ") || row.publicId,
          icon: User,
          category: t("Customers"),
          keywords: [],
          action: goTo(`/operations/customers/customer/${row.publicId}`),
        });
      });

    (inventoryRows ?? [])
      .filter((row) => matches(row.name, row.sku, row.id))
      .slice(0, ENTITY_RESULT_LIMIT)
      .forEach((row) => {
        results.push({
          id: `entity-inventory-${row.id}`,
          title: row.name,
          description: row.sku || row.id,
          icon: Package,
          category: t("Inventory Items"),
          keywords: [],
          action: goTo("/operations/inventory"),
        });
      });

    (supplierRows ?? [])
      .filter((row) => matches(row.name, row.taxId, row.id))
      .slice(0, ENTITY_RESULT_LIMIT)
      .forEach((row) => {
        results.push({
          id: `entity-supplier-${row.id}`,
          title: row.name,
          description: row.taxId || row.id,
          icon: Building2,
          category: t("Suppliers"),
          keywords: [],
          action: goTo(`/operations/suppliers-orders/supplier/${row.id}`),
        });
      });

    (catalogRows ?? [])
      .filter((row) => matches(row.customName, row.id))
      .slice(0, ENTITY_RESULT_LIMIT)
      .forEach((row) => {
        results.push({
          id: `entity-catalog-${row.id}`,
          title: row.customName,
          description: row.categoryLabel || row.id,
          icon: Tag,
          category: t("Products & Services"),
          keywords: [],
          action: goTo("/operations/products-services"),
        });
      });

    (vehicleRows ?? [])
      .filter((row) =>
        matches(
          row.make,
          row.model,
          `${row.make} ${row.model}`,
          row.licensePlate,
          row.publicId,
        ),
      )
      .slice(0, ENTITY_RESULT_LIMIT)
      .forEach((row) => {
        results.push({
          id: `entity-vehicle-${row.publicId}`,
          title: [row.make, row.model].filter(Boolean).join(" ") || row.publicId,
          description: row.licensePlate || row.publicId,
          icon: Car,
          category: t("Vehicles"),
          keywords: [],
          action: goTo(`/operations/vehicles/vehicle/${row.publicId}`),
        });
      });

    return results;
  }, [
    entitySearchEnabled,
    trimmedSearch,
    customerRows,
    inventoryRows,
    supplierRows,
    catalogRows,
    vehicleRows,
    navigate,
    onOpenChange,
  ]);

  // Filter commands based on search; entity results render below them.
  const filteredCommands = useMemo(() => {
    if (!search.trim()) return commands;

    const searchLower = search.toLowerCase();
    const matchingCommands = commands.filter(
      (cmd) =>
        cmd.title.toLowerCase().includes(searchLower) ||
        cmd.description?.toLowerCase().includes(searchLower) ||
        cmd.keywords.some((kw) => kw.toLowerCase().includes(searchLower)) ||
        cmd.category.toLowerCase().includes(searchLower),
    );
    return [...matchingCommands, ...entityCommands];
  }, [search, commands, entityCommands]);

  // Group filtered commands by category
  const groupedCommands = useMemo(() => {
    const groups: Record<string, CommandAction[]> = {};
    filteredCommands.forEach((cmd) => {
      if (!groups[cmd.category]) {
        groups[cmd.category] = [];
      }
      groups[cmd.category].push(cmd);
    });
    return groups;
  }, [filteredCommands]);

  // Reset selected index when search changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [search]);

  // Keep the highlighted result in view (no smooth scroll: it would ignore reduced motion).
  useEffect(() => {
    commandRefs.current[selectedIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [selectedIndex]);

  // One highlight for keyboard and pointer: the arrows move it, the pointer
  // takes it when it moves, and Enter runs it.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!open) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) =>
          prev < filteredCommands.length - 1 ? prev + 1 : prev,
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev > 0 ? prev - 1 : prev));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (filteredCommands[selectedIndex]) {
          saveRecentSearch(search);
          filteredCommands[selectedIndex].action();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, selectedIndex, filteredCommands, search, saveRecentSearch]);

  // Reset state when dialog closes
  useEffect(() => {
    if (!open) {
      setSearch("");
      setSelectedIndex(0);
    }
  }, [open]);

  const handleClearSearch = useCallback(() => {
    setSearch("");
    setSelectedIndex(0);
  }, []);

  const handleSearchKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== "Escape" || !search.trim()) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      handleClearSearch();
    },
    [handleClearSearch, search],
  );

  const handleCommandClick = (cmd: CommandAction) => {
    saveRecentSearch(search);
    cmd.action();
  };

  const hasResults = filteredCommands.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        style={
          anchor
            ? ({
                "--cc-top": `${anchor.top}px`,
                "--cc-left": `${anchor.left}px`,
                "--cc-width": `${anchor.width}px`,
                "--cc-height": `${anchor.height}px`,
              } as CSSProperties)
            : undefined
        }
        className={cn(
          "flex flex-col max-h-[min(30rem,calc(100dvh-1.5rem))] max-w-2xl gap-0 overflow-hidden p-0 sm:max-h-[min(30rem,calc(100dvh-2.5rem))]",
          anchor &&
            "korvin-palette left-[var(--cc-left)] top-[var(--cc-top)] w-[var(--cc-width)] max-w-none translate-x-0 translate-y-0 rounded-lg sm:w-[var(--cc-width)] sm:max-h-[min(30rem,calc(100dvh-var(--cc-top)-1rem))]",
        )}
        onEscapeKeyDown={(event) => {
          if (!search.trim()) {
            return;
          }

          event.preventDefault();
          handleClearSearch();
        }}
      >
        <DialogTitle className="sr-only">{t("Command Palette")}</DialogTitle>
        <DialogDescription className="sr-only">
          {t("Search for actions, pages, and more")}
        </DialogDescription>
        <div className={anchor ? "shrink-0 h-[calc(var(--cc-height)-1px)] border-b border-border bg-foreground/[0.03]" : "border-b border-border p-3"}>
          <SearchField
            rootClassName={anchor ? "h-full" : undefined}
            className={anchor ? "h-full rounded-none border-0 bg-transparent shadow-none focus-visible:border-0 focus-visible:shadow-none focus-visible:ring-0" : undefined}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            onClear={handleClearSearch}
            placeholder={t("Search for actions, pages, and more...")}
            clearLabel={t("Clear search")}
            showShortcutHint={false}
            enableGlobalShortcut={false}
            aria-controls="command-palette-results"
            aria-activedescendant={hasResults ? optionId(selectedIndex) : undefined}
            autoFocus
          />
        </div>

        <VerticalScrollFades surface="card" className="flex min-h-0 flex-col" viewportClassName="min-h-0">
          <div className="p-2">
            {!search && recentSearches.length > 0 && (
              <div className="mb-2">
                <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                  {t("Recent Searches")}
                </div>
                <div className="flex flex-wrap gap-1.5 px-2 pb-1">
                  {recentSearches.map((recent, idx) => (
                    <Button
                      key={idx}
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setSearch(recent)}
                    >
                      {recent}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {!hasResults ? (
              <EmptyState
                density="compact"
                icon={<Search />}
                title={t("No results found")}
                description={t("Try a different search term")}
              />
            ) : (
              <div
                id="command-palette-results"
                role="listbox"
                aria-label={t("Command Palette")}
              >
                {Object.entries(groupedCommands).map(([category, cmds]) => (
                  <div
                    key={category}
                    role="group"
                    aria-label={category}
                    className="mb-2 last:mb-0"
                  >
                    <div
                      aria-hidden="true"
                      className="px-2 py-1.5 text-xs font-medium text-muted-foreground"
                    >
                      {category}
                    </div>
                    {cmds.map((cmd) => {
                      const globalIndex = filteredCommands.indexOf(cmd);
                      const isSelected = globalIndex === selectedIndex;

                      return (
                        <button
                          key={cmd.id}
                          id={optionId(globalIndex)}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          // The search field keeps the focus; the arrows move the highlight.
                          tabIndex={-1}
                          ref={(el) => (commandRefs.current[globalIndex] = el)}
                          onClick={() => handleCommandClick(cmd)}
                          onMouseMove={() => {
                            if (!isSelected) setSelectedIndex(globalIndex);
                          }}
                          className={cn(
                            "flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-[0.8125rem] transition-colors duration-fast ease-korvin",
                            isSelected && "bg-secondary",
                          )}
                        >
                          <cmd.icon
                            className={cn(
                              "h-4 w-4 shrink-0",
                              isSelected ? "text-foreground" : "text-muted-foreground",
                            )}
                          />
                          <span className="min-w-0 truncate font-medium text-foreground">
                            {cmd.title}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">
                            {cmd.description}
                          </span>
                          {isSelected ? <Kbd>↵</Kbd> : null}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </div>
        </VerticalScrollFades>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5">
              <Kbd>↑↓</Kbd>
              {t("Navigate")}
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>↵</Kbd>
              {t("Select")}
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>Esc</Kbd>
              {t("Close")}
            </span>
          </div>
          <span role="status" className="tabular-nums">
            {filteredCommands.length} {t("results")}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default CommandPalette;
