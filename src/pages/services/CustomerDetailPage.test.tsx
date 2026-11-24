import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { CustomerSaleRecord } from "@/lib/storage";

const useRpcQueryMock = vi.fn();

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    hasOrganization: true,
  }),
}));

vi.mock("@/hooks/useOrgRole", () => ({
  useOrgRole: () => ({
    canEdit: true,
  }),
}));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

vi.mock("@/context/PageActionsContext", () => ({
  useSetPageActions: () => undefined,
}));

vi.mock("framer-motion", () => {
  const Bare = ({ children }: { children?: ReactNode }) => <div>{children}</div>;

  // Minimal MotionValue stub for useSpring / useMotionValueEvent
  const motionValue = {
    get: () => 0,
    set: () => {},
    on: () => () => {},
  };

  return {
    motion: {
      div: Bare,
      section: Bare,
    },
    useReducedMotion: () => true,
    AnimatePresence: Bare,
    useSpring: () => motionValue,
    useMotionValueEvent: () => {},
  };
});

vi.mock("@/components/ui/value-line-bar-chart", () => ({
  ValueLineBarChart: ({ title }: { title?: string }) => (
    <div data-testid="sales-chart"><h3>{title}</h3></div>
  ),
}));

vi.mock("@/components/services/ServicePageShell", () => ({
  OPERATION_PAGE_ACCENTS: {
    customers: "none",
  },
  ServicePageShell: ({
    breadcrumbs,
    title,
    description,
    actions,
    metrics,
    children,
    showFatalError,
    fatalErrorTitle,
    fatalErrorDescription,
    fatalErrorAction,
    showEmptyState,
    emptyState,
  }: {
    breadcrumbs?: ReactNode;
    title?: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
    metrics?: ReactNode;
    children?: ReactNode;
    showFatalError?: boolean;
    fatalErrorTitle?: ReactNode;
    fatalErrorDescription?: ReactNode;
    fatalErrorAction?: ReactNode;
    showEmptyState?: boolean;
    emptyState?: ReactNode;
  }) => (
    <div>
      {breadcrumbs}
      <h1>{title}</h1>
      {description ? <div>{description}</div> : null}
      {actions}
      {metrics}
      {showFatalError ? (
        <div>
          <div>{fatalErrorTitle}</div>
          <div>{fatalErrorDescription}</div>
          {fatalErrorAction}
        </div>
      ) : showEmptyState ? (
        emptyState
      ) : (
        children
      )}
    </div>
  ),
  ServicePageInitialSkeleton: () => <div data-testid="service-page-skeleton" />,
}));

vi.mock("@/components/customers/customer-country-map", () => ({
  CustomerCountryFigure: () => <div>Customer country map</div>,
}));

vi.mock("@/hooks/use-geocode", () => ({
  useGeocode: () => ({
    coordinates: null,
    zoom: 2,
    tier: "none",
    isLoading: false,
  }),
}));

vi.mock("@/components/ui/map", () => ({
  Map: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MapTileLayer: () => null,
  MapMarker: () => null,
}));

vi.mock("@/components/customers/PurchaseHistory", () => ({
  default: ({ customerId }: { customerId: string }) => (
    <div>Purchase history for {customerId}</div>
  ),
}));

vi.mock("@/components/customers/CustomerDialog", () => ({
  default: () => <div>Customer dialog</div>,
}));

import CustomerDetailPage from "@/pages/services/CustomerDetailPage";

const CUSTOMER_FIXTURE = {
  publicId: "CUS-AAAABBBB",
  customerType: "business" as const,
  fullName: "Alice Doe",
  companyName: "Acme SA",
  taxId: "123456789",
  taxOffice: "Athens",
  email: "alice@acme.test",
  phone: "+302100000000",
  address: "42 Ermou Street",
  city: "Athens",
  postalCode: "10563",
  country: "GRC",
  customerSince: "2025-01-01",
  lastPurchaseDate: "2026-03-03",
  totalPurchases: 1200,
  totalVisits: 6,
  averagePurchaseValue: 200,
  customerSegment: "vip" as const,
  preferredContactMethod: "email" as const,
  marketingConsent: true,
  notes: "Prefers invoice follow-up by email.",
  isActive: true,
  createdAt: Date.parse("2025-01-01T00:00:00.000Z"),
  updatedAt: Date.parse("2026-03-04T00:00:00.000Z"),
};

const SALES_FIXTURES: CustomerSaleRecord[] = [
  {
    id: "SAL-AAAABBBB",
    customerId: "CUS-AAAABBBB",
    customerName: "Alice Doe",
    companyName: "Acme SA",
    date: "2026-03-03",
    amount: 700,
    paymentMethod: "card",
    notes: "Priority delivery",
    items: [{ catalogItemId: "PSV-AAAABBBB", quantity: 2, unitPrice: 350, discountAmount: 0, vatRate: 24, lineTotal: 700 }],
  },
  {
    id: "SAL-AAAABBBC",
    customerId: "CUS-AAAABBBB",
    customerName: "Alice Doe",
    companyName: "Acme SA",
    date: "2026-02-14",
    amount: 500,
    paymentMethod: "transfer",
    notes: "Quarterly replenishment",
    items: [{ catalogItemId: "PSV-AAAABBBC", quantity: 1, unitPrice: 500, discountAmount: 0, vatRate: 24, lineTotal: 500 }],
  },
];

describe("CustomerDetailPage", () => {
  beforeEach(() => {
    useRpcQueryMock.mockReset();
  });

  it("opens directly on a customer route and navigates back to customers", async () => {
    const user = userEvent.setup();

    useRpcQueryMock.mockImplementation((_query: unknown, args: unknown) => {
      if ((args as { id?: string })?.id === "CUS-AAAABBBB") {
        return { data: CUSTOMER_FIXTURE };
      }

      if (args && Object.keys(args as Record<string, unknown>).length === 0) {
        return { data: SALES_FIXTURES };
      }

      return { data: undefined };
    });

    render(
      <TooltipProvider delayDuration={0}>
        <MemoryRouter initialEntries={["/operations/customers/customer/CUS-AAAABBBB"]}>
          <Routes>
            <Route path="/operations/customers" element={<div>Customers List</div>} />
            <Route path="/operations/customers/customer/:customerId" element={<CustomerDetailPage />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: /Alice Doe/, level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Business details", level: 3 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Contact details", level: 3 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Customer sales", level: 3 })).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Customers" }));

    await waitFor(() => {
      expect(screen.getByText("Customers List")).toBeInTheDocument();
    });
  });

  it("shows the invalid-customer state when the record is missing", async () => {
    useRpcQueryMock.mockImplementation((_query: unknown, args: unknown) => {
      if ((args as { id?: string })?.id === "CUS-MISSING1") {
        return { data: null };
      }

      if (args && Object.keys(args as Record<string, unknown>).length === 0) {
        return { data: [] };
      }

      return { data: undefined };
    });

    render(
      <TooltipProvider delayDuration={0}>
        <MemoryRouter initialEntries={["/operations/customers/customer/CUS-MISSING1"]}>
          <Routes>
            <Route path="/operations/customers/customer/:customerId" element={<CustomerDetailPage />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>,
    );

    expect(await screen.findByText("No customer found")).toBeInTheDocument();
    expect(
      screen.getByText("This customer record could not be located."),
    ).toBeInTheDocument();
  });
});
