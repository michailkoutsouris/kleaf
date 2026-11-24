import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { IconContext } from "@/components/ui/phosphor-icons";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import {
  invalidateOrganizationScope,
  queryClient,
  queryPersistOptions,
} from "@/lib/query-client";
import { lazy, Suspense, useEffect, useRef, type ReactElement } from "react";
import { Spinner } from "@/components/ui/spinner";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
  useLocation,
  useParams,
} from "react-router-dom";
import { ScrollToTop } from "./components/ScrollToTop";
import { RouteInteractionGuard } from "@/components/RouteInteractionGuard";
import Layout from "@/components/Layout";
import { useLanguage } from "@/lib/i18n";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { BroProvider } from "@/context/BroContext";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { PageBackgroundProvider } from "@/context/PageBackgroundContext";
import {
  UserPreferencesSyncProvider,
  useUserPreferencesSync,
} from "@/context/UserPreferencesSyncContext";
import { UniversalLoaderProvider } from "@/context/UniversalLoaderContext";
import { KeyboardMacroProvider } from "@/context/KeyboardMacroContext";
import { LiveSyncProvider } from "@/components/LiveSyncProvider";
import OfflineModePrompt from "@/components/OfflineModePrompt";
import { ConvexErrorBoundary } from "@/components/ConvexErrorBoundary";
import OnboardingGate from "@/components/OnboardingGate";
import { VersionUpdatePrompt } from "@/components/VersionUpdatePrompt";
import { RpcConflictDialog } from "@/components/RpcConflictDialog";
// Pages are lazy route-level chunks: the initial bundle carries only the shell
// (providers, layout, guards); each page loads on first navigation and is
// cached by the browser afterwards.
const Login = lazy(() => import("./pages/Login"));
const Signup = lazy(() => import("./pages/Signup"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const SharePage = lazy(() => import("./pages/SharePage"));
const BookingPage = lazy(() => import("./pages/BookingPage"));
const ManageBookingPage = lazy(() => import("./pages/ManageBookingPage"));
const NotFound = lazy(() => import("./pages/NotFound"));
const AccountSettings = lazy(() => import("./pages/settings/AccountSettings"));
const Billing = lazy(() => import("./pages/settings/Billing"));
const Pricing = lazy(() => import("./pages/Pricing"));
const OrganizationSettings = lazy(
  () => import("./pages/settings/OrganizationSettings"),
);
const OrganizationSetup = lazy(
  () => import("./pages/onboarding/OrganizationSetup"),
);
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const Operations = lazy(() => import("./pages/Operations"));
const BroChat = lazy(() => import("./pages/BroChat"));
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

/** Content-area fallback while a route chunk downloads (the Layout shell —
 *  sidebar/navbar — stays mounted above this). */
const RouteChunkFallback = () => (
  <div className="flex h-[50vh] items-center justify-center">
    <Spinner className="size-6 text-muted-foreground" />
  </div>
);

/**
 * Protected Route Component.
 * Used for the rare protected page that opts out of the persistent shell
 * (e.g. organization onboarding renders full-screen without the sidebar).
 * Wraps children with `ConvexErrorBoundary` and the auth-resolution gate.
 */
const ProtectedRoute = ({ element }: { element: ReactElement }) => {
  return (
    <ConvexErrorBoundary>
      <OnboardingGate>{element}</OnboardingGate>
    </ConvexErrorBoundary>
  );
};

/**
 * Layout-level protected route. Renders the persistent `<Layout>` shell once
 * for every nested route below, so the sidebar, navbar, command palette and
 * notification center stay mounted across navigations. Pages render into
 * `<Outlet />` inside Layout's `<main>`.
 *
 * This is what eliminates the previous per-page `<Layout>` unmount/re-mount
 * cycle on every route change (and the sidebar lag that came with it).
 */
const ProtectedLayoutRoute = () => {
  return (
    <ConvexErrorBoundary>
      <OnboardingGate>
        <BroProvider>
          <Layout>
            {/* Inner boundary: a lazy page chunk suspends here, keeping the
                sidebar/navbar shell mounted instead of bubbling to the outer
                route-level Suspense. */}
            <Suspense fallback={<RouteChunkFallback />}>
              <Outlet />
            </Suspense>
          </Layout>
        </BroProvider>
      </OnboardingGate>
    </ConvexErrorBoundary>
  );
};

const LegacyPathRedirect = ({ to }: { to: string }) => {
  const location = useLocation();

  return <Navigate to={`${to}${location.search}${location.hash}`} replace />;
};

const LegacyCustomerDetailRedirect = () => {
  const { customerId } = useParams();
  const location = useLocation();
  const normalizedCustomerId = (customerId ?? "").replace(/^customer-/, "");

  return (
    <Navigate
      to={`/operations/customers/customer/${normalizedCustomerId}${location.search}${location.hash}`}
      replace
    />
  );
};

const AppRoutes = () => {
  return (
    <Suspense fallback={<RouteChunkFallback />}>
      <Routes>
      {/* App root redirects to dashboard */}
      <Route index element={<Navigate to="/dashboard" replace />} />

      {/* Auth */}
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />

      {/* Public pricing (shareable; subscribing requires sign-in). */}
      <Route path="/pricing" element={<Pricing />} />

      {/* Public customer share-links (token = capability; no session) */}
      <Route path="/share/:token" element={<SharePage />} />
      {/* Public booking page (live slots; token = capability) */}
      <Route path="/book/:token" element={<BookingPage />} />
      <Route path="/book/manage/:manageToken" element={<ManageBookingPage />} />

      {/* Onboarding (protected, but renders full-screen without the
          persistent sidebar shell — users may not have an org yet). */}
      <Route
        path="/onboarding/organization"
        element={<ProtectedRoute element={<OrganizationSetup />} />}
      />

      {/* Protected app pages — share one persistent <Layout> shell. The
          sidebar/navbar/command palette/notification center mount once and
          stay mounted across navigations; pages render into the inner
          `<Outlet />`. */}
      <Route element={<ProtectedLayoutRoute />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/settings/account" element={<AccountSettings />} />
        <Route path="/settings/billing" element={<Billing />} />
        <Route
          path="/settings/organization"
          element={<OrganizationSettings />}
        />
        <Route path="/operations" element={<Operations />} />
        <Route path="/bro" element={<BroChat />} />
        <Route
          path="/operations/products-services"
          element={<ProductsServices />}
        />
        <Route
          path="/operations/accommodation"
          element={<AccommodationService />}
        />
        <Route path="/operations/inventory" element={<InventoryService />} />
        <Route path="/operations/customers" element={<CustomerService />} />
        <Route
          path="/operations/customers/customer/:customerId"
          element={<CustomerDetailPage />}
        />
        <Route path="/operations/personnel" element={<PersonnelService />} />
        <Route path="/operations/reports" element={<ReportBuilderService />} />
        <Route path="/operations/locations" element={<LocationsService />} />
        <Route path="/operations/sales" element={<ReportsService />} />
        <Route path="/operations/quotes" element={<QuotesService />} />
        <Route path="/operations/crm" element={<CrmService />} />
        <Route path="/operations/invoicing" element={<InvoicingService />} />
        <Route
          path="/operations/suppliers-orders"
          element={<SuppliersAndOrdersService />}
        />
        <Route
          path="/operations/suppliers-orders/supplier/:supplierId"
          element={<SupplierDetailPage />}
        />
        <Route
          path="/operations/register-closure"
          element={<RegisterClosureService />}
        />
        <Route path="/operations/vehicles" element={<VehiclesService />} />
        <Route
          path="/operations/vehicles/vehicle/:vehicleId"
          element={<VehicleDetailPage />}
        />
        <Route
          path="/operations/appointments"
          element={<AppointmentsService />}
        />
        <Route path="/operations/calendar" element={<CalendarService />} />
        <Route path="/operations/history" element={<HistoryService />} />
      </Route>

      {/* Redirect-only routes — no element to render under <Layout>, so they
          stay at the top level and resolve to a `<Navigate />` immediately. */}
      {/* /core retired 2026-07: its tabs live in their canonical pages
          (Suppliers & Orders — incl. the Expenses tab — and Register Closure). */}
      <Route
        path="/core"
        element={<LegacyPathRedirect to="/operations/suppliers-orders" />}
      />
      <Route
        path="/products-services"
        element={<LegacyPathRedirect to="/operations/products-services" />}
      />
      <Route
        path="/settings/webui"
        element={<Navigate to="/settings/organization" replace />}
      />
      <Route
        path="/operations/customers/:customerId"
        element={<LegacyCustomerDetailRedirect />}
      />
      <Route
        path="/operations/procurement"
        element={<LegacyPathRedirect to="/operations/suppliers-orders" />}
      />
      <Route
        path="/operations/suppliers"
        element={<LegacyPathRedirect to="/operations/suppliers-orders" />}
      />
      <Route
        path="/operations/purchase-orders"
        element={<LegacyPathRedirect to="/operations/suppliers-orders" />}
      />

      {/* Legacy services routes */}
      <Route
        path="/services"
        element={<LegacyPathRedirect to="/operations" />}
      />
      <Route
        path="/services/products-services"
        element={<LegacyPathRedirect to="/operations/products-services" />}
      />
      <Route
        path="/services/accommodation"
        element={<LegacyPathRedirect to="/operations/accommodation" />}
      />
      <Route
        path="/services/inventory"
        element={<LegacyPathRedirect to="/operations/inventory" />}
      />
      <Route
        path="/services/customers"
        element={<LegacyPathRedirect to="/operations/customers" />}
      />
      <Route
        path="/services/customers/customer/:customerId"
        element={<LegacyCustomerDetailRedirect />}
      />
      <Route
        path="/services/customers/:customerId"
        element={<LegacyCustomerDetailRedirect />}
      />
      <Route
        path="/services/personnel"
        element={<LegacyPathRedirect to="/operations/personnel" />}
      />
      <Route
        path="/services/reports"
        element={<LegacyPathRedirect to="/operations/sales" />}
      />
      <Route
        path="/services/sales"
        element={<LegacyPathRedirect to="/operations/sales" />}
      />
      <Route
        path="/services/invoicing"
        element={<LegacyPathRedirect to="/operations/invoicing" />}
      />
      <Route
        path="/services/procurement"
        element={<LegacyPathRedirect to="/operations/suppliers-orders" />}
      />
      <Route
        path="/services/suppliers-orders"
        element={<LegacyPathRedirect to="/operations/suppliers-orders" />}
      />
      <Route
        path="/services/suppliers"
        element={<LegacyPathRedirect to="/operations/suppliers-orders" />}
      />
      <Route
        path="/services/purchase-orders"
        element={<LegacyPathRedirect to="/operations/suppliers-orders" />}
      />
      <Route
        path="/services/calendar"
        element={<LegacyPathRedirect to="/operations/calendar" />}
      />
      <Route
        path="/services/appointments"
        element={<LegacyPathRedirect to="/operations/appointments" />}
      />
      <Route
        path="/privacy-policy"
        element={<PrivacyPolicy />}
      />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
};

/**
 * Remove only the previous organization partition. User-scoped queries and the
 * new organization's independently persisted partition remain intact.
 */
const OrganizationCacheReset = () => {
  const { activeOrganizationId } = useAuth();
  const previousOrgRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (previousOrgRef.current === undefined) {
      previousOrgRef.current = activeOrganizationId;
      return;
    }
    if (previousOrgRef.current !== activeOrganizationId) {
      const previousOrganizationId = previousOrgRef.current;
      previousOrgRef.current = activeOrganizationId;
      if (previousOrganizationId) {
        void invalidateOrganizationScope(queryClient, previousOrganizationId, {
          remove: true,
        });
      }
    }
  }, [activeOrganizationId]);

  return null;
};

const PreferenceAwareAppShell = () => {
  useUserPreferencesSync();
  useLanguage(); // re-render the app tree on language change so `t()` updates live

  return (
    <KeyboardMacroProvider>
      <OrganizationCacheReset />
      <VersionUpdatePrompt />
      <RpcConflictDialog />
      <LiveSyncProvider>
        <ConvexErrorBoundary>
          <PageActionsProvider>
            <PageBackgroundProvider>
              <ScrollToTop />
              <RouteInteractionGuard />
              <AppRoutes />
              <OfflineModePrompt />
            </PageBackgroundProvider>
          </PageActionsProvider>
        </ConvexErrorBoundary>
      </LiveSyncProvider>
    </KeyboardMacroProvider>
  );
};

const App = () => (
  <PersistQueryClientProvider
    client={queryClient}
    persistOptions={queryPersistOptions}
  >
    <IconContext.Provider value={{ weight: "bold" }}>
      <TooltipProvider>
        <Toaster />
        <BrowserRouter
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <UniversalLoaderProvider>
            <AuthProvider>
              <UserPreferencesSyncProvider>
                <PreferenceAwareAppShell />
              </UserPreferencesSyncProvider>
            </AuthProvider>
          </UniversalLoaderProvider>
        </BrowserRouter>
      </TooltipProvider>
    </IconContext.Provider>
  </PersistQueryClientProvider>
);

export default App;
