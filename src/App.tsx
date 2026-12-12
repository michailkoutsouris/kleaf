import { Toaster } from "@/components/ui/toaster";
import { TooltipLayer } from "@/components/ui/tooltip-layer";
import { IconContext } from "@/components/ui/phosphor-icons";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/query-client";
import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import Layout from "@/components/Layout";
import { DASHBOARD_PATH, MODULES, recordRoute, type ModuleId, type RecordModuleId } from "@/lib/modules";
import { useFormatLocale } from "@/lib/formats";
import { useLanguage } from "@/lib/i18n";
import { BusinessProvider } from "@/context/BusinessContext";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { RpcConflictDialog } from "@/components/RpcConflictDialog";
import { BusinessFileGate } from "@/components/desktop/BusinessFileGate";
import { UpdateReadyNotice } from "@/components/desktop/UpdateReadyNotice";
// Pages are lazy route-level chunks: the initial bundle carries only the shell
// (providers, layout, guards); each page loads on first navigation and is
// cached by the browser afterwards.
const DashboardPage = lazy(() => import("@/features/dashboard/DashboardPage"));
const NotFound = lazy(() => import("@/components/NotFound"));
const SettingsPage = lazy(
  () => import("@/features/settings/SettingsPage"),
);
const AccommodationPage = lazy(
  () => import("@/features/accommodation/AccommodationPage"),
);
const InventoryPage = lazy(
  () => import("@/features/inventory/InventoryPage"),
);
const CustomersPage = lazy(() => import("@/features/customers/CustomersPage"));
const CustomerDetailPage = lazy(
  () => import("@/features/customers/CustomerDetailPage"),
);
const SalesPage = lazy(() => import("@/features/sales/SalesPage"));
const ReportsPage = lazy(
  () => import("@/features/reports/ReportsPage"),
);
const LocationsPage = lazy(
  () => import("@/features/locations/LocationsPage"),
);
const SuppliersOrdersPage = lazy(
  () => import("@/features/suppliers-orders/SuppliersOrdersPage"),
);
const SupplierDetailPage = lazy(
  () => import("@/features/suppliers-orders/SupplierDetailPage"),
);
const RegisterClosurePage = lazy(
  () => import("@/features/register-closure/RegisterClosurePage"),
);
const PersonnelPage = lazy(
  () => import("@/features/personnel/PersonnelPage"),
);
const VehiclesPage = lazy(() => import("@/features/vehicles/VehiclesPage"));
const VehicleDetailPage = lazy(
  () => import("@/features/vehicles/VehicleDetailPage"),
);
const AppointmentsPage = lazy(
  () => import("@/features/appointments/AppointmentsPage"),
);
const QuotesPage = lazy(
  () => import("@/features/quotes/QuotesPage"),
);
const CrmPage = lazy(() => import("@/features/crm/CrmPage"));
const InvoicingPage = lazy(
  () => import("@/features/invoicing/InvoicingPage"),
);
const CalendarPage = lazy(() => import("@/features/calendar/CalendarPage"));
const HistoryPage = lazy(() => import("@/features/history/HistoryPage"));
const ProductsServicesPage = lazy(() => import("@/features/products-services/ProductsServicesPage"));

// Every module's page, and the record pages; the addresses come from the registry (lib/modules.ts).
const PAGES: Record<ModuleId, LazyExoticComponent<ComponentType>> = {
  dashboard: DashboardPage,
  sales: SalesPage,
  invoicing: InvoicingPage,
  quotes: QuotesPage,
  customers: CustomersPage,
  crm: CrmPage,
  "register-closure": RegisterClosurePage,
  "products-services": ProductsServicesPage,
  inventory: InventoryPage,
  "suppliers-orders": SuppliersOrdersPage,
  calendar: CalendarPage,
  appointments: AppointmentsPage,
  vehicles: VehiclesPage,
  accommodation: AccommodationPage,
  reports: ReportsPage,
  history: HistoryPage,
  personnel: PersonnelPage,
  locations: LocationsPage,
  settings: SettingsPage,
};
const RECORD_PAGES: Partial<Record<RecordModuleId, LazyExoticComponent<ComponentType>>> = {
  customers: CustomerDetailPage,
  "suppliers-orders": SupplierDetailPage,
  vehicles: VehicleDetailPage,
};

const AppRoutes = () => {
  return (
    <Routes>
      <Route index element={<Navigate to={DASHBOARD_PATH} replace />} />

      {/* App pages share one persistent <Layout> shell. The sidebar, navbar
          and command palette mount once and stay mounted across navigations;
          pages render into the inner `<Outlet />`. */}
      <Route element={<Layout />}>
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
  );
};

const PreferenceAwareAppShell = () => {
  useLanguage(); // re-render the app tree on language change so `t()` updates live
  useFormatLocale(); // and on a format change, so every date and number re-formats

  return (
    <BusinessProvider>
      <RpcConflictDialog />
      <AppErrorBoundary>
        <PageActionsProvider>
          <AppRoutes />
        </PageActionsProvider>
      </AppErrorBoundary>
    </BusinessProvider>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <IconContext.Provider value={{ weight: "bold" }}>
      <TooltipLayer />
      {/* The router is above the gate, so the gate's screens and controls navigate with it. */}
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <BusinessFileGate>
          <UpdateReadyNotice />
          {/* Inside the gate: locking clears the toasts. */}
          <Toaster />
          <PreferenceAwareAppShell />
        </BusinessFileGate>
      </BrowserRouter>
    </IconContext.Provider>
  </QueryClientProvider>
);

export default App;
