import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import AppointmentDialog from "./AppointmentDialog";
import type { ServiceAppointmentRecord } from "./appointments-storage";
import type { StoreCatalogItem } from "@/features/products-services/catalog-storage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const diagnosis = {
  id: "APT-AAAABBBB",
  publicId: "APT-AAAABBBB",
  vehicleId: "VEH-AAAABBBB",
  personnelPublicId: "PER-AAAABBBB",
  servicePublicId: "PSV-AAAABBBB",
  locationId: "LOC-AAAABBBB",
  scheduledStart: "2030-07-22T10:00",
  status: "scheduled",
  appointmentType: "diagnosis",
  createdAt: 0,
  version: 3,
} as ServiceAppointmentRecord;

/** The local service: empty lists, and a save that echoes what it was sent. Returns what the dialog saved. */
function serve() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
    Response.json(url.endsWith("serviceAppointments.upsertServiceAppointment") ? { ...diagnosis, ...JSON.parse(String(init?.body)) } : []),
  );
  vi.stubGlobal("fetch", fetchMock);
  return () =>
    fetchMock.mock.calls
      .filter(([url]) => url === "/api/rpc/serviceAppointments.upsertServiceAppointment")
      .map(([, init]) => JSON.parse(String(init?.body)));
}

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;

describe("AppointmentDialog", () => {
  afterEach(() => {
    queryClient.clear();
    vi.useRealTimers();
  });

  // Regression: the schedule's dialog always saved "service" and dropped the
  // vehicle, turning a workshop diagnosis into a plain service visit.
  it("keeps the workshop type and vehicle when edited from the schedule", async () => {
    const saved = serve();
    const services = [{ id: "PSV-AAAABBBB", customName: "Check", isActive: true } as StoreCatalogItem];
    render(<AppointmentDialog open onClose={vi.fn()} appointment={diagnosis} services={services} />, { wrapper });

    await userEvent.setup().click(screen.getByRole("button", { name: /update appointment/i }));

    await waitFor(() =>
      expect(saved()).toEqual([
        expect.objectContaining({
          id: "APT-AAAABBBB",
          expectedVersion: 3,
          appointmentType: "diagnosis",
          vehicleId: "VEH-AAAABBBB",
          personnelId: "PER-AAAABBBB",
        }),
      ]),
    );
  });

  // Regression: the schedule asked a workshop visit for a service and staff
  // member it never had, so it could not be saved there, and hid its vehicle.
  it("opens a workshop visit as one wherever it is opened", async () => {
    const saved = serve();
    const bare = { ...diagnosis, personnelPublicId: null, servicePublicId: null };
    render(<AppointmentDialog open onClose={vi.fn()} appointment={bare} />, { wrapper });

    expect(screen.getByText("Vehicle")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: /update appointment/i }));

    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ id: "APT-AAAABBBB", vehicleId: "VEH-AAAABBBB" })]));
  });

  // Regression: a customer with no phone or email on record sent null, which the form refused.
  it("saves a customer's appointment that has no phone or email on record", async () => {
    const saved = serve();
    const services = [{ id: "PSV-AAAABBBB", customName: "Check", isActive: true } as StoreCatalogItem];
    const appointment = { ...diagnosis, customerId: "CUS-AAAABBBB", customerName: "Ann", customerPhone: null, customerEmail: null };
    render(<AppointmentDialog open onClose={vi.fn()} appointment={appointment} services={services} />, { wrapper });

    await userEvent.setup().click(screen.getByRole("button", { name: /update appointment/i }));

    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ id: "APT-AAAABBBB", customerId: "CUS-AAAABBBB", customerName: "Ann" })]));
    expect(saved()[0]).not.toHaveProperty("customerPhone");
    expect(saved()[0]).not.toHaveProperty("customerEmail");
  });

  // The Vehicles workshop books a new visit for tomorrow at 09:00 with no end.
  it("starts a new workshop visit tomorrow at 09:00 with the end left open", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2030, 6, 21, 14, 7));
    serve();
    render(<AppointmentDialog open onClose={vi.fn()} initial={{ workshop: true }} />, { wrapper });

    expect(screen.getByRole("button", { name: /start time/i })).toHaveTextContent(/jul 22, 2030 at 9:00/i);
    expect(screen.getByRole("button", { name: /end time/i })).toHaveTextContent(/pick date & time/i);
  });
});
