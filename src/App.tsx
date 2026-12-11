import { Toaster } from "@/components/ui/toaster";
import { TooltipLayer } from "@/components/ui/tooltip-layer";
import { TooltipProvider } from "@/components/ui/tooltip";
import { IconContext } from "@/components/ui/phosphor-icons";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/query-client";
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from "react";
import { PageSkeleton } from "@/components/ui/skeleton";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
} from "react-router-dom";
import { RouteInteractionGuard } from "@/components/RouteInteractionGuard";
import Layout from "@/components/Layout";
import { DASHBOARD_PATH, MODULES, recordRoute, type ModuleId, type RecordModuleId } from "@/lib/modules";
import { useFormatLocale } from "@/lib/formats";
import { useBusinessCountrySync } from "@/hooks/use-business-country-sync";
import { useBusinessTimeZoneSync } from "@/hooks/use-business-time-zone-sync";
import { useLanguage } from "@/lib/i18n";
import { PageActionsProvider } from "@/context/PageActionsContext";
import {
  UserPreferencesSyncProvider,
  useUserPreferencesSync,
} from "@/context/UserPreferencesSyncContext";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { RpcConflictDialog } from "@/components/RpcConflictDialog";
import { BusinessFileGate } from "@/components/desktop/BusinessFileGate";
import { UpdateReadyNotice } from "@/components/desktop/UpdateReadyNotice";
// Pages are lazy route-level chunks: the initial bundle carries only the shell
// (providers, layout, guards); each page loads on first navigation and is
// cached by the browser afterwards.
const Dashboard = lazy(() => import("./pages/Dashboard"));
const NotFound = lazy(() => import("./pages/NotFound"));
const OrganizationSettings = lazy(
  () => import("./pages/settings/OrganizationSettings"),
);
const AccommodationService = lazy(
  () => import("./pages/services/AccommodationService"),
);
const InventoryService = lazy(
  () => import("./pages/services/InventoryService"),
);
const CustomerService = lazy(() => import("./pages/services/CustomerService"));
const CustomerDetailPage = lazy(
  () => import("./pages/services/CustomerDetailPage"),
);
const ReportsService = lazy(() => import("./pages/services/ReportsService"));
const ReportBuilderService = lazy(
  () => import("./pages/services/ReportBuilderService"),
);
const LocationsService = lazy(
  () => import("./pages/services/LocationsService"),
);
const SuppliersAndOrdersService = lazy(
  () => import("./pages/services/SuppliersAndOrdersService"),
);
const SupplierDetailPage = lazy(
  () => import("./pages/services/SupplierDetailPage"),
);
const RegisterClosureService = lazy(
  () => import("./pages/services/RegisterClosureService"),
);
const PersonnelService = lazy(
  () => import("./pages/services/PersonnelService"),
);
const VehiclesService = lazy(() => import("./pages/services/VehiclesService"));
const VehicleDetailPage = lazy(
  () => import("./pages/services/VehicleDetailPage"),
);
const AppointmentsService = lazy(
  () => import("./pages/services/AppointmentsService"),
);
const QuotesService = lazy(
  () => import("./pages/services/QuotesService"),
);
const CrmService = lazy(() => import("./pages/services/CrmService"));
const InvoicingService = lazy(
  () => import("./pages/services/InvoicingService"),
);
const CalendarService = lazy(() => import("./pages/services/CalendarService"));
const HistoryService = lazy(() => import("./pages/services/HistoryService"));
const ProductsServices = lazy(() => import("./pages/ProductsServices"));

/** While a page's chunk loads, its place holds the shape of a page (the shell stays mounted). */
const RouteChunkFallback = () => <PageSkeleton />;

/**
 * Layout-level route. Renders the persistent `<Layout>` shell once
 * for every nested route below, so the sidebar, navbar, command palette and
 * notification center stay mounted across navigations. Pages render into
 * `<Outlet />` inside Layout's `<main>`.
 *
 * This is what eliminates the previous per-page `<Layout>` unmount/re-mount
 * cycle on every route change (and the sidebar lag that came with it).
 */
const AppLayoutRoute = () => {
  return (
    <AppErrorBoundary>
      <Layout>
        {/* Inner boundary: a lazy page chunk suspends here, keeping the
            sidebar/navbar shell mounted instead of bubbling to the outer
            route-level Suspense. */}
        <Suspense fallback={<RouteChunkFallback />}>
          <Outlet />
        </Suspense>
      </Layout>
    </AppErrorBoundary>
  );
};

// Every module's page, and the record pages; the addresses come from the registry (lib/modules.ts).
const PAGES: Record<ModuleId, LazyExoticComponent<ComponentType>> = {
  dashboard: Dashboard,
  sales: ReportsService,
  invoicing: InvoicingService,
  quotes: QuotesService,
  customers: CustomerService,
  crm: CrmService,
  "register-closure": RegisterClosureService,
  "products-services": ProductsServices,
  inventory: InventoryService,
  "suppliers-orders": SuppliersAndOrdersService,
  calendar: CalendarService,
  appointments: AppointmentsService,
  vehicles: VehiclesService,
  accommodation: AccommodationService,
  reports: ReportBuilderService,
  history: HistoryService,
  personnel: PersonnelService,
  locations: LocationsService,
  settings: OrganizationSettings,
};
const RECORD_PAGES: Partial<Record<RecordModuleId, LazyExoticComponent<ComponentType>>> = {
  customers: CustomerDetailPage,
  "suppliers-orders": SupplierDetailPage,
  vehicles: VehicleDetailPage,
};

const AppRoutes = () => {
  return (
    <Suspense fallback={<RouteChunkFallback />}>
      <Routes>
      <Route index element={<Navigate to={DASHBOARD_PATH} replace />} />

      {/* App pages share one persistent <Layout> shell. The sidebar, navbar
          and command palette mount once and stay mounted across navigations;
          pages render into the inner `<Outlet />`. */}
      <Route element={<AppLayoutRoute />}>
        {(Object.keys(PAGES) as ModuleId[]).map((id) => {
          const Page = PAGES[id];
          return <Route key={id} path={MODULES[id].path} element={<Page />} />;
        })}
        {(Object.keys(RECORD_PAGES) as RecordModuleId[]).map((id) => {
          const Page = RECORD_PAGES[id]!;
          return <Route key={id} path={recordRoute(id)} element={<Page />} />;
        })}
        {/* An address with no page says so inside the shell: the sidebar is the way out. */}
        <Route path="*" element={<NotFound />} />
      </Route>

      </Routes>
    </Suspense>
  );
};

const PreferenceAwareAppShell = () => {
  useUserPreferencesSync();
  useLanguage(); // re-render the app tree on language change so `t()` updates live
  useFormatLocale(); // and on a format change, so every date and number re-formats
  useBusinessTimeZoneSync(); // and on a business time zone change, so every "today" is that zone's
  useBusinessCountrySync();

  return (
    <>
      <RpcConflictDialog />
      <AppErrorBoundary>
        <PageActionsProvider>
          <RouteInteractionGuard />
          <AppRoutes />
        </PageActionsProvider>
      </AppErrorBoundary>
    </>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <IconContext.Provider value={{ weight: "bold" }}>
      <TooltipProvider>
        <TooltipLayer />
        <UserPreferencesSyncProvider>
          {/* The router is above the gate, so the gate's screens and controls navigate with it. */}
          <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <BusinessFileGate>
              <UpdateReadyNotice />
              {/* Inside the gate: locking clears the toasts. */}
              <Toaster />
              <PreferenceAwareAppShell />
            </BusinessFileGate>
          </BrowserRouter>
        </UserPreferencesSyncProvider>
      </TooltipProvider>
    </IconContext.Provider>
  </QueryClientProvider>
);

export default App;
