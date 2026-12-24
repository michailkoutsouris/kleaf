import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { appWrapper } from "@/test/render";
import { serveRpc } from "@/test/service";
import AppointmentDialog from "./AppointmentDialog";
import type { ServiceAppointmentRecord } from "./appointments-storage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const diagnosis = {
  id: "APT-AAAABBBB",
  publicId: "APT-AAAABBBB",
  vehicleId: "VEH-AAAABBBB",
  personnelId: "PER-AAAABBBB",
  serviceId: "PSV-AAAABBBB",
  locationId: "LOC-AAAABBBB",
  scheduledStart: "2030-07-22T10:00",
  status: "scheduled",
  appointmentType: "diagnosis",
  createdAt: 0,
  version: 3,
} as ServiceAppointmentRecord;

/** The local service: empty lists, and a save that echoes what it was sent. Returns what the dialog saved. */
function serve() {
  const service = serveRpc({ "serviceAppointments.upsertServiceAppointment": (args) => ({ ...diagnosis, ...args }) as never });
  return () => service.sent("serviceAppointments.upsertServiceAppointment");
}

const wrapper = appWrapper();

describe("AppointmentDialog", () => {
  afterEach(() => vi.useRealTimers());

  // Regression: the schedule's dialog always saved "service" and dropped the
  // vehicle, turning a workshop diagnosis into a plain service visit.
  it("keeps the workshop type and vehicle when edited from the schedule", async () => {
    const saved = serve();
    render(<AppointmentDialog open onClose={vi.fn()} appointment={diagnosis} />, { wrapper });

    await userEvent.setup().click(screen.getByRole("button", { name: /save changes/i }));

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
    const bare = { ...diagnosis, personnelId: null, serviceId: null };
    render(<AppointmentDialog open onClose={vi.fn()} appointment={bare} />, { wrapper });

    expect(screen.getByText("Vehicle")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ id: "APT-AAAABBBB", vehicleId: "VEH-AAAABBBB" })]));
  });

  // Regression: a customer with no phone or email on record sent null, which the form refused.
  it("saves a customer's appointment that has no phone or email on record", async () => {
    const saved = serve();
    const appointment = { ...diagnosis, customerId: "CUS-AAAABBBB", customerName: "Ann", customerPhone: null, customerEmail: null };
    render(<AppointmentDialog open onClose={vi.fn()} appointment={appointment} />, { wrapper });

    await userEvent.setup().click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ id: "APT-AAAABBBB", customerId: "CUS-AAAABBBB", customerName: "Ann" })]));
    expect(saved()[0]).not.toHaveProperty("customerPhone");
    expect(saved()[0]).not.toHaveProperty("customerEmail");
  });

  // Regression: with no customer on record, the contact typed at the booking was saved empty.
  it("keeps a walk-in's own name, phone and email", async () => {
    const saved = serve();
    const walkIn = { ...diagnosis, customerId: null, customerName: "Walk In", customerPhone: "+302101234567", customerEmail: "walk@in.example" };
    render(<AppointmentDialog open onClose={vi.fn()} appointment={walkIn} />, { wrapper });

    await userEvent.setup().click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() =>
      expect(saved()).toEqual([expect.objectContaining({ customerName: "Walk In", customerPhone: "+302101234567", customerEmail: "walk@in.example" })]),
    );
  });

  it("keeps showing the service an appointment was booked for after it is deactivated, marked inactive", async () => {
    serveRpc({
      "catalog.listCatalogItems": () => [{ id: "PSV-AAAABBBB", customName: "Old wash", isActive: false, durationMinutes: 30 }] as never,
    });
    const visit = { ...diagnosis, appointmentType: "service", vehicleId: null } as ServiceAppointmentRecord;
    render(<AppointmentDialog open onClose={vi.fn()} appointment={visit} />, { wrapper });

    await userEvent.setup().click(await screen.findByText("Old wash"));
    expect(await screen.findByText(/· Inactive$/)).toBeInTheDocument();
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

  it("names what its vehicle and bay already have at that time until the time moves, and never stops the save", async () => {
    const mine = { ...diagnosis, bayLabel: "Lift 1", scheduledEnd: "2030-07-22T11:00", durationMinutes: 60 } as ServiceAppointmentRecord;
    const other = (publicId: string, more: Partial<ServiceAppointmentRecord>) => ({ ...mine, id: publicId, publicId, scheduledStart: "2030-07-22T10:30", scheduledEnd: "2030-07-22T11:30", ...more });
    const service = serveRpc({
      "serviceAppointments.listServiceAppointments": [
        mine,
        other("APT-1", { customerName: "Ann", bayLabel: null }),
        other("APT-2", { customerName: null, vehicleId: null, bayLabel: "lift 1" }),
        other("APT-3", { customerName: "Elsewhere", vehicleId: null, locationId: "LOC-OTHER" }),
      ],
      "rentalAgreements.listRentalAgreements": [
        { publicId: "RNT-1", vehicleId: "VEH-AAAABBBB", customerId: "CUS-1", agreementStatus: "reserved", pickupAt: "2030-07-21T10:00", expectedReturnAt: "2030-07-22T18:00" },
      ],
    });
    const user = userEvent.setup();
    render(<AppointmentDialog open onClose={vi.fn()} appointment={mine} />, { wrapper });

    const warning = await screen.findByText(/^This vehicle has another appointment at that time: Ann \(Jul 22, 2030.* 10:30\sAM – 11:30\sAM\)\. Lift 1 is already taken at that time: Walk-in customer \(.*\)\. This vehicle is rented out at that time: RNT-1 \(.*\)\.$/);
    expect(screen.getByRole("button", { name: /^Start time/ })).toHaveAccessibleDescription(expect.stringContaining(warning.textContent!));
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    expect(await service.firstSent("serviceAppointments.upsertServiceAppointment")).toMatchObject({ id: "APT-AAAABBBB", bayLabel: "Lift 1" });

    await user.click(screen.getByRole("button", { name: /^Start time/ }));
    await user.click(screen.getByRole("button", { name: /July 23, 2030/ }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: /^End time/ }));
    await user.click(screen.getByRole("button", { name: /July 23, 2030/ }));
    await waitFor(() => expect(screen.queryByText(/at that time/)).toBeNull());
  });
});
