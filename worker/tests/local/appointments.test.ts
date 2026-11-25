// Appointments on the internal schedule, through the local service's dispatch
// (ticket "Appointments on an internal schedule; public booking removed").
// Parity fixture for the handler and slot-engine checks of the web-era
// scripts/booking-test.ts and the appointment-flow checks of
// scripts/booking-authenticated-test.ts: their sign-in and organization
// fixtures are the fixed local owner, their raw SQL runs on the business file,
// and their public booking page checks are gone with the page.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

const ALL_WEEK = Object.fromEntries(
  ["1", "2", "3", "4", "5", "6", "7"].map((day) => [day, { enabled: true, start: "09:00", end: "12:00" }]),
);

/** A business file with a location, a one-hour consultation and a staff member who offers it 09:00-12:00 every day. */
async function scheduleFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  const location = await mutate(service, "locations.upsertLocation", { name: "Consultation Studio", type: "office" });
  const topic = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Consultation",
    defaultPrice: 50,
    itemType: "service",
    unitLabel: "service",
    appointmentDurationMinutes: 60,
    locationId: location.publicId,
    manualTemplate: { categoryCode: "96.02", categoryLabel: "Personal services", templateName: "Consultation" },
  });
  const staff = await mutate(service, "personnel.upsertPersonnel", {
    firstName: "Maria",
    lastName: "Staff",
    employmentType: "full_time",
    employmentStatus: "active",
    locationId: location.publicId,
    workingHours: ALL_WEEK,
    bookableServiceIds: [topic.id],
  });
  return { ...file, locationId: location.publicId as string, serviceId: topic.id as string, staffId: staff.publicId as string };
}

describe("appointments on the internal schedule", () => {
  it("book a staff member without any vehicle, carrying the customer's contact details and the staff member's location", async () => {
    const { service, path, staffId, serviceId, locationId } = await scheduleFile();

    const saved = await mutate(service, "serviceAppointments.upsertServiceAppointment", {
      personnelId: staffId,
      serviceId,
      customerName: "Maria",
      customerPhone: "6900000000",
      customerEmail: "maria@example.test",
      scheduledStart: "2030-07-22T10:00",
      scheduledEnd: "2030-07-22T11:00",
      status: "scheduled",
      appointmentType: "service",
      notes: "First consultation",
    });

    expect(saved.publicId).toMatch(/^APT-/);
    expect(await call(service, "serviceAppointments.listServiceAppointments")).toEqual([saved]);
    const db = await inspect(path);
    expect(
      db.all(
        "SELECT customer_name, customer_phone, customer_email, personnel_public_id, service_public_id, vehicle_id, location_id, status, appointment_type, total_price, duration_minutes FROM service_appointments",
      ),
    ).toEqual([
      {
        customer_name: "Maria",
        customer_phone: "6900000000",
        customer_email: "maria@example.test",
        personnel_public_id: staffId,
        service_public_id: serviceId,
        vehicle_id: null,
        location_id: locationId,
        status: "scheduled",
        appointment_type: "service",
        total_price: 50,
        duration_minutes: 60,
      },
    ]);
    expect(db.all("SELECT count(*) AS n FROM vehicles")).toEqual([{ n: 0 }]);
  });
});
