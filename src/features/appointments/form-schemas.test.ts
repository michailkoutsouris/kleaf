import { describe, expect, it } from "vitest";

import { validationIssues } from "@/lib/validation";
import { closureSchema, serviceAppointmentSchema } from "./form-schemas";

describe("serviceAppointmentSchema", () => {
  it("accepts a universal service and staff booking without a vehicle", () => {
    const parsed = serviceAppointmentSchema.parse({
      vehicleId: null,
      customerId: "CUS-UNIVERSAL",
      personnelId: "PER-UNIVERSAL",
      serviceId: "PSV-UNIVERSAL",
      scheduledStart: "2026-07-20T09:00",
      scheduledEnd: "2026-07-20T10:00",
      status: "scheduled",
      appointmentType: "service",
    });

    expect(parsed.vehicleId).toBeNull();
    expect(parsed.personnelId).toBe("PER-UNIVERSAL");
    expect(parsed.serviceId).toBe("PSV-UNIVERSAL");
  });

  it("shows only the required message when the start is cleared and an end is set", () => {
    const issues = validationIssues(serviceAppointmentSchema, {
      scheduledStart: "",
      scheduledEnd: "2026-07-20T10:00",
      status: "scheduled",
      appointmentType: "service",
    });

    expect(issues[0]).toEqual({ field: "scheduledStart", message: "Pick a start time for the appointment." });
    expect(issues.map((issue) => issue.field)).not.toContain("scheduledEnd");
  });
});

describe("closureSchema", () => {
  const entry = { personnelIds: ["PER-1"], startDate: "2026-07-20", endDate: "2026-07-20", startTime: "09:00", endTime: "17:00", allDay: false };

  it("shows every refusal at once: the staff member, and an end before the start", () => {
    const issues = validationIssues(closureSchema, { ...entry, personnelIds: [], endTime: "08:00" });

    expect(issues).toEqual([
      { field: "personnelIds", message: "Choose a staff member before saving the closure." },
      { field: "end", message: "End time must be after start time" },
    ]);
  });

  it("asks for the times unless the entry is all day", () => {
    expect(validationIssues(closureSchema, { ...entry, startTime: "", endTime: "" }).map((issue) => issue.field)).toEqual(["start", "end"]);
    expect(validationIssues(closureSchema, { ...entry, startTime: "", endTime: "", allDay: true })).toEqual([]);
  });
});
