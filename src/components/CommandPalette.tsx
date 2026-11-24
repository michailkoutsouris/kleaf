import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { SearchField } from "@/components/ui/search-field";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { AnimatedIcon } from "@/components/ui/animated-action-icon";
import { t } from "@/lib/i18n";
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
  Clock,
  Star,
  ArrowRight,
  CommandIcon,
  Tag,
  MapPin,
  Warehouse,
} from "@/components/ui/phosphor-icons";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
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
  badge?: string;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Stable args object so the entity-search queries keep a stable TanStack key.
const EMPTY_ARGS = {};
// Cap results per entity section so the list stays scannable.
const ENTITY_RESULT_LIMIT = 5;

const CommandPalette = ({ open, onOpenChange }: CommandPaletteProps) => {
  const navigate = useNavigate();
  const { hasOrganization } = useAuth();
  const [search, setSearch] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const commandRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // ── Entity search (server data via the TanStack cache) ─────────────
  // Only fetch while the palette is open and the user typed 2+ characters;
  // these lists are usually already cached from page visits.
  const trimmedSearch = search.trim();
  const entitySearchEnabled =
    open && Boolean(hasOrganization) && trimmedSearch.length >= 2;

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

  // Load recent searches from localStorage
  useEffect(() => {
    const saved = localStorage.getItem("commandPaletteRecent");
    if (saved) {
      try {
        setRecentSearches(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to load recent searches", e);
      }
    }
  }, []);

  // Save recent search
  const saveRecentSearch = useCallback(
    (searchTerm: string) => {
      if (!searchTerm.trim()) return;
      const updated = [
        searchTerm,
        ...recentSearches.filter((s) => s !== searchTerm),
      ].slice(0, 5);
      setRecentSearches(updated);
      localStorage.setItem("commandPaletteRecent", JSON.stringify(updated));
    },
    [recentSearches],
  );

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
        title: t("Bills"),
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
        title: t("Store Data"),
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

  // Scroll selected item into view
  useEffect(() => {
    if (commandRefs.current[selectedIndex]) {
      commandRefs.current[selectedIndex]?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, [selectedIndex]);

  // Track if keyboard navigation is being used
  const [isKeyboardNavigation, setIsKeyboardNavigation] = useState(false);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!open) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        setIsKeyboardNavigation(true);
        setSelectedIndex((prev) =>
          prev < filteredCommands.length - 1 ? prev + 1 : prev,
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setIsKeyboardNavigation(true);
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
    setIsKeyboardNavigation(false);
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="grid max-h-[min(30rem,calc(100dvh-1.5rem))] max-w-2xl grid-rows-[auto,minmax(0,1fr),auto] gap-0 overflow-hidden p-0 sm:max-h-[min(30rem,calc(100dvh-2.5rem))] [&>button]:hidden"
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
        <div className="sticky top-0 z-10 flex shrink-0 items-center border-b border-border bg-card px-4 py-3">
          <SearchField
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            onClear={handleClearSearch}
            placeholder={t("Search for actions, pages, and more...")}
            rootClassName="flex-1"
            className="border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 text-base"
            clearLabel={t("Clear search")}
            showShortcutHint={false}
            enableGlobalShortcut={false}
            searchIcon={
              <AnimatedIcon icon={Search} className="h-4 w-4" />
            }
            autoFocus
          />
          <div className="flex items-center gap-1 text-xs text-muted-foreground ml-2">
            <kbd className="pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded-md border border-border-strong/70 bg-secondary/70 px-1.5 font-mono text-[10px] font-medium text-muted-foreground opacity-100">
              <CommandIcon className="h-3 w-3" />K
            </kbd>
          </div>
        </div>

        <ScrollArea className="min-h-0">
          <div className="p-4">
            {!search && recentSearches.length > 0 && (
              <div className="mb-4">
                <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground flex items-center gap-2">
                  <Clock className="h-3 w-3" />
                  {t("Recent Searches")}
                </div>
                <div className="flex flex-wrap gap-2 px-2 py-2">
                  {recentSearches.map((recent, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                        setSearch(recent);
                        setIsKeyboardNavigation(false);
                      }}
                      className="inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-semibold transition-all duration-fast ease-korvin focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80 cursor-pointer"
                    >
                      {recent}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredCommands.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Search className="h-12 w-12 mx-auto mb-2 opacity-50" />
                <p>{t("No results found")}</p>
                <p className="text-sm">{t("Try a different search term")}</p>
              </div>
            ) : (
              Object.entries(groupedCommands).map(([category, cmds]) => (
                <div key={category} className="mb-4 last:mb-0">
                  <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                    {category}
                  </div>
                  <div className="space-y-1">
                    {cmds.map((cmd, idx) => {
                      const globalIndex = filteredCommands.indexOf(cmd);
                      const isSelected = globalIndex === selectedIndex;

                      return (
                        <button
                          key={cmd.id}
                          ref={(el) => (commandRefs.current[globalIndex] = el)}
                          onClick={() => handleCommandClick(cmd)}
                          className={`w-full flex items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-fast ease-korvin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                            isSelected && isKeyboardNavigation
                              ? "bg-muted text-foreground"
                              : !isKeyboardNavigation &&
                                "hover:bg-secondary hover:text-foreground"
                          }`}
                          onMouseEnter={() => {
                            if (!isKeyboardNavigation) {
                              setSelectedIndex(globalIndex);
                            }
                          }}
                          onMouseMove={() => {
                            if (isKeyboardNavigation) {
                              setIsKeyboardNavigation(false);
                            }
                          }}
                        >
                          <div className="korvin-icon-chip flex h-8 w-8 items-center justify-center rounded-md">
                            <cmd.icon className="h-4 w-4" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium">
                                {cmd.title}
                              </span>
                              {cmd.badge && (
                                <Badge
                                  icon={null}
                                  variant="outline"
                                  className="text-[10px] h-5 px-1"
                                >
                                  {cmd.badge}
                                </Badge>
                              )}
                            </div>
                            {cmd.description && (
                              <p className="text-xs text-muted-foreground truncate">
                                {cmd.description}
                              </p>
                            )}
                          </div>
                          {isSelected && isKeyboardNavigation && (
                            <ArrowRight className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </ScrollArea>

        <div className="sticky bottom-0 z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-secondary/62 px-4 py-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex items-center gap-1">
              <kbd className="rounded-md border border-border-strong/70 bg-secondary/70 px-1.5 py-0.5">
                ↑↓
              </kbd>
              {t("Navigate")}
            </span>
            <span className="flex items-center gap-1">
              <kbd className="rounded-md border border-border-strong/70 bg-secondary/70 px-1.5 py-0.5">
                ↵
              </kbd>
              {t("Select")}
            </span>
            <span className="flex items-center gap-1">
              <kbd className="rounded-md border border-border-strong/70 bg-secondary/70 px-1.5 py-0.5">
                Esc
              </kbd>
              {t("Close")}
            </span>
          </div>
          <div className="ml-auto flex items-center gap-1 max-sm:ml-0">
            <Star className="h-3 w-3" />
            <span>
              {filteredCommands.length} {t("results")}
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default CommandPalette;
