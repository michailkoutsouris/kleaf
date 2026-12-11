import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import AppointmentDialog from "@/components/appointments/AppointmentDialog";
import type { ServiceAppointmentRecord } from "@/lib/appointments-storage";
import type { StoreCatalogItem } from "@/lib/catalog-storage";

const saveMock = vi.fn();

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: [] }) }));
vi.mock("@/lib/appointments-storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/appointments-storage")>()),
  saveServiceAppointment: (...args: unknown[]) => saveMock(...args),
}));

beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    scrollIntoView: () => {},
  });
});

const diagnosis: ServiceAppointmentRecord = {
  id: "APT-AAAABBBB",
  publicId: "APT-AAAABBBB",
  vehicleId: "VEH-AAAABBBB",
  personnelPublicId: "PER-AAAABBBB",
  servicePublicId: "PSV-AAAABBBB",
  locationId: "LOC-AAAABBBB",
  scheduledStart: "2030-07-22T10:00",
  status: "scheduled",
  appointmentType: "diagnosis",
  assignedTechnicianName: "Nikos",
  createdAt: 0,
  version: 3,
};

describe("AppointmentDialog", () => {
  // Regression: the schedule's dialog always saved "service" and dropped the
  // vehicle, turning a workshop diagnosis into a plain service visit.
  it("keeps the workshop type and vehicle when edited from the schedule", async () => {
    saveMock.mockResolvedValue(diagnosis);
    const services = [{ id: "PSV-AAAABBBB", customName: "Check", isActive: true } as StoreCatalogItem];
    render(<AppointmentDialog open onClose={vi.fn()} appointment={diagnosis} services={services} />);

    await userEvent.setup().click(screen.getByRole("button", { name: /update appointment/i }));

    await waitFor(() =>
      expect(saveMock).toHaveBeenCalledWith(
        expect.objectContaining({ appointmentType: "diagnosis", vehicleId: "VEH-AAAABBBB", assignedTechnicianName: "Nikos" }),
        { id: "APT-AAAABBBB", expectedVersion: 3 },
      ),
    );
  });

  afterEach(() => vi.useRealTimers());

  // The Vehicles workshop books a new visit for tomorrow at 09:00 with no end, as it did before the merge.
  it("starts a new workshop visit tomorrow at 09:00 with the end left open", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2030, 6, 21, 14, 7));
    render(<AppointmentDialog open onClose={vi.fn()} workshop />);

    expect(screen.getByRole("button", { name: /start time/i })).toHaveTextContent(/jul 22, 2030 at 9:00/i);
    expect(screen.getByRole("button", { name: /end time/i })).toHaveTextContent(/pick date & time/i);
  });
});
