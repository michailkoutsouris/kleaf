import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import {
  MODULES,
  moduleFilters,
  moduleForPath,
  modulePath,
  NAV_MODULES,
  PALETTE_PAGES,
  quickCreate,
  recordPath,
  recordRoute,
  useLinkedRecord,
  useModuleTab,
  useQuickCreate,
  useRequestedFilters,
  type ModuleId,
} from "./modules";
import { RPC_CATALOGUE, type RpcModule } from "@/shared/rpc-catalogue";

describe("the module registry", () => {
  it("leaves the default tab out of the address", () => {
    expect(modulePath("suppliers-orders", "suppliers")).toBe("/operations/suppliers-orders");
    expect(modulePath("suppliers-orders", "expenses")).toBe("/operations/suppliers-orders?tab=expenses");
  });

  it("addresses a record by its page or by the parameter its list opens it from", () => {
    expect(recordPath("customers", "CUS-1")).toBe("/operations/customers/customer/CUS-1");
    expect(recordPath("invoicing", "INV 1")).toBe("/operations/invoicing?invoice=INV%201");
    expect(recordRoute("vehicles")).toBe("/operations/vehicles/vehicle/:id");
    expect(recordRoute("crm")).toBeUndefined();
  });

  it("finds the module of a record page", () => {
    expect(moduleForPath("/operations/customers/customer/CUS-1")).toBe("customers");
    expect(moduleForPath("/operations/nothing")).toBeUndefined();
  });

  it("puts every module but Settings in the sidebar and the palette once", () => {
    const sidebar = NAV_MODULES.map((item) => item.id);
    expect(new Set(sidebar).size).toBe(sidebar.length);
    expect([...sidebar, "dashboard", "settings"].sort()).toEqual(Object.keys(MODULES).sort());
    const palette = PALETTE_PAGES.map((page) => page.id);
    expect(new Set(palette).size).toBe(palette.length);
    expect(palette).toEqual(expect.arrayContaining(["dashboard", ...sidebar, "suppliers-orders:expenses"]));
  });
});

describe("what a page reads from its address", () => {
  let address = "";
  function Address() {
    const location = useLocation();
    address = `${location.pathname}${location.search}`;
    return null;
  }
  const at = (entry: string | { pathname: string; state: unknown }) =>
    function Wrapper({ children }: { children: ReactNode }) {
      return (
        <MemoryRouter initialEntries={[entry]}>
          {children}
          <Address />
        </MemoryRouter>
      );
    };

  it("opens the linked record once the rows hold it, then drops the parameter", () => {
    const open = vi.fn();
    const rows = [{ publicId: "INV-1" }, { publicId: "INV-2" }];
    const { rerender } = renderHook(
      ({ list }) => useLinkedRecord("invoicing", list, (row) => row.publicId, open),
      { wrapper: at("/operations/invoicing?invoice=INV-2"), initialProps: { list: undefined as typeof rows | undefined } },
    );
    expect(open).not.toHaveBeenCalled();
    rerender({ list: rows });
    expect(open).toHaveBeenCalledWith(rows[1]);
    expect(address).toBe("/operations/invoicing");
  });

  it("reads an unknown tab as the default and leaves the default out of the address", () => {
    const { result } = renderHook(() => useModuleTab("vehicles"), { wrapper: at("/operations/vehicles?tab=nope") });
    expect(result.current[0]).toBe("vehicles");
    act(() => result.current[1]("rentals"));
    expect(result.current[0]).toBe("rentals");
    expect(address).toBe("/operations/vehicles?tab=rentals");
    act(() => result.current[1]("vehicles"));
    expect(address).toBe("/operations/vehicles");
  });

  it("leaves a desktop-only tab out of the dev web build and reads it as the default", () => {
    const { result } = renderHook(() => useModuleTab("settings"), { wrapper: at("/settings/organization?tab=agents") });
    expect(result.current[0]).toBe("business");
    expect(result.current[2].map((tab) => tab.id)).not.toContain("agents");
  });

  it("opens the quick-create form the page was reached for, once", () => {
    const bill = vi.fn();
    const { rerender } = renderHook(() => useQuickCreate({ bill }), {
      wrapper: at({ pathname: "/operations/suppliers-orders", state: quickCreate("bill").state }),
    });
    rerender();
    expect(bill).toHaveBeenCalledTimes(1);
  });

  it("hands a filtered link's filters to the page once, even when the tab is not the default", () => {
    const link = moduleFilters("suppliers-orders", "expenses", [{ id: "status", value: ["unpaid"] }]);
    expect(link.to).toBe("/operations/suppliers-orders?tab=expenses");
    const apply = vi.fn();
    const { rerender } = renderHook(() => useRequestedFilters(apply), {
      wrapper: at({ pathname: "/operations/suppliers-orders", state: link.state }),
    });
    rerender();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith([{ id: "status", value: ["unpaid"] }]);
  });
});

describe("a page's agent area", () => {
  // The RPC modules each page's records are read and written through.
  const RPCS_OF: Partial<Record<ModuleId, RpcModule[]>> = {
    sales: ["customerSales", "recurringSales", "receivables"],
    invoicing: ["invoices", "fiscalDocuments"],
    quotes: ["quotes"],
    customers: ["customers", "priceLists"],
    crm: ["crm"],
    "register-closure": ["registerClosures"],
    "products-services": ["catalog", "productBundles", "productComponents", "productSuppliers"],
    inventory: ["inventory", "tracking"],
    "suppliers-orders": ["suppliers", "purchaseOrders", "recurringExpenses"],
    calendar: ["calendar"],
    appointments: ["serviceAppointments", "staffAvailability"],
    vehicles: ["vehicles", "repairOrders", "rentalAgreements", "vehicleSalesListings", "checkInLog"],
    accommodation: ["bookings"],
    reports: ["reports"],
    history: ["activity"],
    personnel: ["personnel", "shifts"],
    locations: ["locations"],
  };

  it.each(Object.entries(RPCS_OF))("is %s's sidebar group, for every RPC module it uses", (id, rpcModules) => {
    const group = (MODULES[id as ModuleId] as { group?: string }).group;
    for (const rpcModule of rpcModules) expect(`${rpcModule}: ${RPC_CATALOGUE[rpcModule].area}`).toBe(`${rpcModule}: ${group}`);
  });
});
