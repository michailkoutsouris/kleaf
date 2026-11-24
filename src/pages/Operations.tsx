import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import PageTransition from "@/components/PageTransition";
import { NEUTRAL_PAGE_ACCENT } from "@/components/services/ServicePageShell";
import { useSetPageBackground } from "@/context/PageBackgroundContext";
import { t } from "@/lib/i18n";
import {
  type OperationModuleId,
  usePinnedOperations,
} from "@/lib/operation-pins";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/glass";
import { Button } from "@/components/ui/button";
import { PremiumFeatureBadge } from "@/components/billing/PremiumFeatureBadge";
import { AnimatedIcon } from "@/components/ui/animated-action-icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Star,
  Truck,
  CreditCard,
} from "@/components/ui/phosphor-icons";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import type { PremiumFeatureKey } from "@/lib/plans";

type OperationCard = {
  id: OperationModuleId;
  title: string;
  description: string;
  path: string;
  iconShellClass: string;
  hoverSurfaceClass: string;
  premiumFeatures?: PremiumFeatureKey[];
};

const Operations = () => {
  // Layout is hoisted above the routes; the page accent flows through the
  // page-background context to the persistent <main>.
  useSetPageBackground(NEUTRAL_PAGE_ACCENT);

  const navigate = useNavigate();
  const { pinnedOperationSet, toggleOperationPin } = usePinnedOperations();

  useEffect(() => {
    const appName = "LM Korvin";
    const pageTitle = t("Operations");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  const operations: OperationCard[] = [
    {
      id: "accommodation" as OperationModuleId,
      title: t("Accommodation"),
      description: t("Manage Airbnb/Booking.com bookings and tax submissions"),
      path: "/operations/accommodation",
      iconShellClass:
        "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(16,185,129,0.18)_0%,rgba(16,185,129,0.12)_18%,rgba(16,185,129,0.07)_36%,rgba(16,185,129,0.03)_56%,transparent_74%)]",
      premiumFeatures: ["myData"],
    },
    {
      id: "inventory" as OperationModuleId,
      title: t("Inventory"),
      description: t("Manage your product inventory and stock levels"),
      path: "/operations/inventory",
      iconShellClass:
        "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(245,158,11,0.2)_0%,rgba(245,158,11,0.14)_18%,rgba(245,158,11,0.08)_36%,rgba(245,158,11,0.03)_56%,transparent_74%)]",
    },
    {
      id: "products-services" as OperationModuleId,
      title: t("Products & Services"),
      description: t("Build your catalog and standard pricing"),
      path: "/operations/products-services",
      iconShellClass:
        "border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(139,92,246,0.2)_0%,rgba(139,92,246,0.14)_18%,rgba(139,92,246,0.08)_36%,rgba(139,92,246,0.03)_56%,transparent_74%)]",
    },
    {
      id: "customers" as OperationModuleId,
      title: t("Customers"),
      description: t("Track and manage customer information"),
      path: "/operations/customers",
      iconShellClass:
        "border-cyan-500/25 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(6,182,212,0.2)_0%,rgba(6,182,212,0.14)_18%,rgba(6,182,212,0.08)_36%,rgba(6,182,212,0.03)_56%,transparent_74%)]",
    },
    {
      id: "personnel" as OperationModuleId,
      title: t("Working Personnel"),
      description: t("Manage workforce records, official titles and compliance"),
      path: "/operations/personnel",
      iconShellClass:
        "border-teal-500/25 bg-teal-500/10 text-teal-700 dark:text-teal-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(20,184,166,0.2)_0%,rgba(20,184,166,0.14)_18%,rgba(20,184,166,0.08)_36%,rgba(20,184,166,0.03)_56%,transparent_74%)]",
    },
    {
      id: "locations" as OperationModuleId,
      title: t("Locations"),
      description: t("Warehouses, stores and business sites"),
      path: "/operations/locations",
      iconShellClass:
        "border-lime-500/25 bg-lime-500/10 text-lime-700 dark:text-lime-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(132,204,22,0.2)_0%,rgba(132,204,22,0.14)_18%,rgba(132,204,22,0.08)_36%,rgba(132,204,22,0.03)_56%,transparent_74%)]",
    },
    {
      id: "sales" as OperationModuleId,
      title: t("Sales"),
      description: t("Track and analyze customer sales transactions"),
      path: "/operations/sales",
      iconShellClass:
        "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(244,63,94,0.2)_0%,rgba(244,63,94,0.14)_18%,rgba(244,63,94,0.08)_36%,rgba(244,63,94,0.03)_56%,transparent_74%)]",
    },
    {
      id: "quotes" as OperationModuleId,
      title: t("Quotes"),
      description: t("Prepare price offers and convert them into sales"),
      path: "/operations/quotes",
      iconShellClass:
        "border-yellow-500/25 bg-yellow-500/10 text-yellow-700 dark:text-yellow-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(234,179,8,0.2)_0%,rgba(234,179,8,0.14)_18%,rgba(234,179,8,0.08)_36%,rgba(234,179,8,0.03)_56%,transparent_74%)]",
    },
    {
      id: "crm" as OperationModuleId,
      title: t("CRM"),
      description: t("Track sales leads through the pipeline"),
      path: "/operations/crm",
      iconShellClass:
        "border-fuchsia-500/25 bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(217,70,239,0.2)_0%,rgba(217,70,239,0.14)_18%,rgba(217,70,239,0.08)_36%,rgba(217,70,239,0.03)_56%,transparent_74%)]",
    },
    {
      id: "invoicing" as OperationModuleId,
      title: t("Invoicing"),
      description: t("Preview and download generated invoice documents"),
      path: "/operations/invoicing",
      iconShellClass:
        "border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(14,165,233,0.2)_0%,rgba(14,165,233,0.14)_18%,rgba(14,165,233,0.08)_36%,rgba(14,165,233,0.03)_56%,transparent_74%)]",
      premiumFeatures: ["accountingExport"],
    },
    {
      id: "suppliers-orders" as OperationModuleId,
      title: t("Suppliers & Orders"),
      description: t("Suppliers, purchase orders, and expenses"),
      path: "/operations/suppliers-orders",
      iconShellClass:
        "border-orange-500/25 bg-orange-500/10 text-orange-700 dark:text-orange-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(249,115,22,0.2)_0%,rgba(249,115,22,0.14)_18%,rgba(249,115,22,0.08)_36%,rgba(249,115,22,0.03)_56%,transparent_74%)]",
    },
    {
      id: "register-closure" as OperationModuleId,
      title: t("Register Closure"),
      description: t(
        "Record and reconcile daily register closings against recorded sales.",
      ),
      path: "/operations/register-closure",
      iconShellClass:
        "border-green-500/25 bg-green-500/10 text-green-700 dark:text-green-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(34,197,94,0.2)_0%,rgba(34,197,94,0.14)_18%,rgba(34,197,94,0.08)_36%,rgba(34,197,94,0.03)_56%,transparent_74%)]",
    },
    {
      id: "vehicles" as OperationModuleId,
      title: t("Vehicles"),
      description: t(
        "Manage vehicles, repair orders, appointments, sales listings and rentals",
      ),
      path: "/operations/vehicles",
      iconShellClass:
        "border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(99,102,241,0.2)_0%,rgba(99,102,241,0.14)_18%,rgba(99,102,241,0.08)_36%,rgba(99,102,241,0.03)_56%,transparent_74%)]",
    },
    {
      id: "appointments" as OperationModuleId,
      title: t("Appointments"),
      description: t(
        "Schedule service appointments and configure appointment sale prompts",
      ),
      path: "/operations/appointments",
      iconShellClass:
        "border-amber-700/25 bg-amber-700/10 text-amber-700 dark:text-amber-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(217,119,6,0.2)_0%,rgba(217,119,6,0.14)_18%,rgba(217,119,6,0.08)_36%,rgba(217,119,6,0.03)_56%,transparent_74%)]",
    },
    {
      id: "calendar" as OperationModuleId,
      title: t("Calendar"),
      description: t("Plan and review operational dates across every module"),
      path: "/operations/calendar",
      iconShellClass:
        "border-[rgb(190_24_93_/_0.25)] bg-[rgb(190_24_93_/_0.1)] text-[rgb(190_24_93)] dark:text-[rgb(244_114_182)]",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(190,24,93,0.2)_0%,rgba(190,24,93,0.14)_18%,rgba(190,24,93,0.08)_36%,rgba(190,24,93,0.03)_56%,transparent_74%)]",
    },
    {
      id: "reports" as OperationModuleId,
      title: t("Reports"),
      description: t("Build charts and export from your business data"),
      path: "/operations/reports",
      iconShellClass:
        "border-[rgb(20_184_166_/_0.25)] bg-[rgb(20_184_166_/_0.1)] text-[rgb(13_148_136)] dark:text-[rgb(45_212_191)]",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(20,184,166,0.2)_0%,rgba(20,184,166,0.14)_18%,rgba(20,184,166,0.08)_36%,rgba(20,184,166,0.03)_56%,transparent_74%)]",
      premiumFeatures: ["reportBuilder"],
    },
    {
      id: "history" as OperationModuleId,
      title: t("History"),
      description: t("Review every action taken and reverse changes"),
      path: "/operations/history",
      iconShellClass:
        "border-slate-500/25 bg-slate-500/10 text-slate-700 dark:text-slate-300",
      hoverSurfaceClass:
        "bg-[radial-gradient(circle_at_2.75rem_2.75rem,rgba(100,116,139,0.2)_0%,rgba(100,116,139,0.14)_18%,rgba(100,116,139,0.08)_36%,rgba(100,116,139,0.03)_56%,transparent_74%)]",
    },
  ];

  const comingSoon = [
    { id: "shipping", icon: Truck, title: t("Shipping Management") },
    { id: "payments", icon: CreditCard, title: t("Payment Processing") },
  ];

  return (
    <PageTransition>
        <div className="korvin-page">
          <PageHeader
            title={t("Operations")}
            description={t("Operational modules")}
          />

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {operations.map((operation) => {
              const isPinned = pinnedOperationSet.has(operation.id);
              const pinActionLabel = isPinned
                ? `${t("Unpin operation from sidebar")}: ${operation.title}`
                : `${t("Pin operation to sidebar")}: ${operation.title}`;
              return (
                <Card
                  key={operation.id}
                  data-icon-target="true"
                  className="group relative cursor-pointer overflow-hidden border-border bg-card transition-[border-color,box-shadow] duration-300 hover:border-border-strong"
                  onClick={() => navigate(operation.path)}
                >
                  <div
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100",
                      operation.hoverSurfaceClass,
                    )}
                  />
                  <CardHeader className="relative space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div
                        className={cn(
                          "flex h-10 w-10 items-center justify-center rounded-md border transition-[border-color,color] duration-300",
                          operation.iconShellClass,
                        )}
                      >
                        <AnimatedIcon
                          icon={OPERATION_MODULE_ICONS[operation.id]}
                          className="h-6 w-6"
                        />
                      </div>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="transparent"
                            size="icon-sm"
                            className={cn(
                              "relative z-10 text-muted-foreground transition-colors hover:text-amber-500",
                              isPinned && "text-amber-500",
                            )}
                            aria-label={pinActionLabel}
                            aria-pressed={isPinned}
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              toggleOperationPin(operation.id);
                            }}
                          >
                            <Star
                              className={cn(
                                "h-4 w-4",
                                isPinned && "fill-current",
                              )}
                              weight={isPinned ? "fill" : "bold"}
                            />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {pinActionLabel}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle>{operation.title}</CardTitle>
                        {operation.premiumFeatures?.map((feature) => (
                          <PremiumFeatureBadge key={feature} feature={feature} />
                        ))}
                      </div>
                      <CardDescription>{operation.description}</CardDescription>
                    </div>
                  </CardHeader>
                </Card>
              );
            })}
          </div>

          <Card className="border-dashed border-border bg-secondary/25">
            <CardHeader>
              <CardTitle>{t("Coming Soon")}</CardTitle>
              <CardDescription>
                {t("More features are being developed")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {comingSoon.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2.5"
                    >
                      <Icon className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm">{item.title}</span>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </div>
    </PageTransition>
  );
};

export default Operations;
