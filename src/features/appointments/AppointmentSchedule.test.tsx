import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AppointmentSchedule } from "./AppointmentSchedule";
import { setFormatOverride } from "@/lib/formats";
import type { LocationRecord } from "@/features/locations/locations-storage";
import type { Personnel } from "@/features/personnel/personnel-storage";
import type { StaffAvailabilityRecord } from "./staff-availability-storage";
import { readScheduleSettings } from "@/shared/schedule";

const personnel = {
  id: "PER-TEST",
  firstName: "Alex",
  lastName: "Operator",
  fullName: "Alex Operator",
  officialTitleUri: "urn:test:operator",
  officialTitleCode: "operator",
  officialTitleLabelEn: "Operator",
  officialTitleLabelEl: "Χειριστής",
  iscoCode: "0000",
  employmentType: "full_time",
  employmentStatus: "active",
  locationId: "LOC-TEST",
  createdAt: Date.UTC(2026, 6, 15),
  updatedAt: Date.UTC(2026, 6, 15),
} as Personnel;

const location = {
  id: "LOC-TEST",
  publicId: "LOC-TEST",
  name: "Main office",
  code: null,
  type: "office",
  address: null,
  city: null,
  postalCode: null,
  region: null,
  country: null,
  phone: null,
  email: null,
  notes: null,
  isDefault: true,
  createdAt: Date.now(),
  updatedAt: null,
} as LocationRecord;

const secondPersonnel: Personnel = {
  ...personnel,
  id: "PER-SECOND",
  firstName: "Maria",
  lastName: "Manager",
  fullName: "Maria Manager",
  preferredName: "Maria",
  calendarColor: "#0f766e",
};

const renderSchedule = ({
  availability = [],
  onEditClosure = () => undefined,
}: { availability?: StaffAvailabilityRecord[]; onEditClosure?: (entry: StaffAvailabilityRecord) => void } = {}) =>
  render(
    <AppointmentSchedule
      appointments={[]}
      personnel={[personnel, secondPersonnel]}
      services={[]}
      locations={[location]}
      availability={availability}
      schedule={readScheduleSettings(null)}
      onEdit={() => undefined}
      onEditClosure={onEditClosure}
      onCreate={() => undefined}
      onCreateClosure={() => undefined}
    />,
  );

describe("AppointmentSchedule platform toggles", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("uses the platform segmented-toggle geometry and compact icons", () => {
    renderSchedule();

    for (const label of [
      "Locked mode",
      "Appointment mode",
      "Closure mode",
      "Day view",
      "Week view",
      "List view",
    ]) {
      const toggle = screen.getByRole("radio", { name: label });
      expect(toggle).toHaveClass(
        "h-[calc(var(--control-h)-0.25rem)]",
        "w-[calc(var(--control-h)-0.25rem)]",
        "kleaf-segment",
        "p-0",
      );
      expect(toggle).not.toHaveClass("h-9", "px-3");
      expect(toggle).toHaveClass("[&_svg]:size-4");
      expect(toggle.querySelector("svg")).not.toBeNull();
    }
    for (const label of ["Schedule interaction mode", "Schedule views"]) {
      const group = screen.getByRole("radiogroup", { name: label });
      expect(group).toHaveClass(
        "rounded-md",
        "bg-fill-sunken",
        "p-0.5",
      );
      expect(group).not.toHaveClass("border", "border-border");
      expect(group.querySelector('[aria-hidden="true"]')).toHaveClass(
        "absolute",
        "kleaf-segment-indicator",
      );
    }
  });

  it("removes bulk staff actions and toggles each badge independently", async () => {
    const user = userEvent.setup();
    renderSchedule();

    expect(screen.queryByText("Select all")).not.toBeInTheDocument();
    expect(screen.queryByText("Clear")).not.toBeInTheDocument();

    const alex = screen.getByRole("button", { name: /Alex Operator/ });
    const maria = screen.getByRole("button", { name: /Maria/ });
    expect(alex).toHaveAttribute("aria-pressed", "true");
    expect(maria).toHaveAttribute("aria-pressed", "true");

    await user.click(alex);

    expect(alex).toHaveAttribute("aria-pressed", "false");
    expect(maria).toHaveAttribute("aria-pressed", "true");
  });

  it("uses the staff badges as the only single-staff selector in week view", async () => {
    const user = userEvent.setup();
    const { container } = renderSchedule();

    await user.click(screen.getByRole("radio", { name: "Week view" }));

    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    const alex = screen.getByRole("button", { name: /Alex Operator/ });
    const maria = screen.getByRole("button", { name: /Maria/ });
    expect(alex).toHaveAttribute("aria-pressed", "true");
    expect(maria).toHaveAttribute("aria-pressed", "false");

    await user.click(maria);

    expect(alex).toHaveAttribute("aria-pressed", "false");
    expect(maria).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument();
    expect(container.querySelector(".kleaf-schedule-location-control")).not.toBeNull();
    expect(container.querySelector(".kleaf-schedule-view-toggle")).not.toBeNull();
  });

  it("shows the exact policy slot in the hover-to-create target", () => {
    const { container } = renderSchedule();
    const next = screen.getByRole("button", { name: "Next" });
    const nextWorkingDay = new Date();
    let daySteps = 0;
    do {
      nextWorkingDay.setDate(nextWorkingDay.getDate() + 1);
      daySteps += 1;
    } while ([0, 6].includes(nextWorkingDay.getDay()));
    for (let index = 0; index < daySteps; index += 1) {
      fireEvent.click(next);
    }
    const column = container.querySelector<HTMLElement>(
      ".kleaf-schedule-column-body",
    );
    expect(column).not.toBeNull();
    Object.defineProperty(column, "getBoundingClientRect", {
      value: () => ({
        top: 0,
        bottom: 2000,
        left: 0,
        right: 400,
        width: 400,
        height: 2000,
        x: 0,
        y: 0,
        toJSON: () => undefined,
      }),
    });

    fireEvent.pointerMove(column!, { clientX: 200, clientY: 48 });

    const quickCreate = screen.getByRole("button", {
      name: "New appointment 09:00",
    });
    expect(quickCreate).toHaveTextContent("09:00–09:30");
  });

  it("draws a staff member's time off from the availability entries and opens it on click", () => {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const entry: StaffAvailabilityRecord = {
      id: "SAV-TEST",
      personnelIds: [secondPersonnel.id],
      everyone: false,
      kind: "off",
      startDate: date,
      endDate: date,
      allDay: false,
      startTime: "10:00",
      endTime: "11:00",
      recurrence: { frequency: "daily", interval: 1 },
      notes: "Dentist",
      createdAt: 0,
      updatedAt: null,
      version: 1,
    };
    const opened: StaffAvailabilityRecord[] = [];
    renderSchedule({ availability: [entry], onEditClosure: (closure) => opened.push(closure) });

    const block = screen.getByRole("button", { name: "Dentist 10:00" });
    expect(block).toHaveTextContent("10:00–11:00");
    fireEvent.click(block);
    expect(opened).toEqual([entry]);
  });

  it("draws time off for everyone in every staff member's column", () => {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const entry: StaffAvailabilityRecord = {
      id: "SAV-ALL",
      personnelIds: [],
      everyone: true,
      kind: "off",
      startDate: date,
      endDate: date,
      allDay: false,
      startTime: "10:00",
      endTime: "11:00",
      recurrence: null,
      notes: "Team meeting",
      createdAt: 0,
      updatedAt: null,
      version: 1,
    };
    renderSchedule({ availability: [entry] });
    expect(screen.getAllByRole("button", { name: "Team meeting 10:00" })).toHaveLength(2);
  });

  describe("week view", () => {
    afterEach(() => setFormatOverride(null));

    const firstColumnDay = async (locale: string) => {
      setFormatOverride(locale);
      const { container, unmount } = renderSchedule();
      await userEvent.setup().click(screen.getByRole("radio", { name: "Week view" }));
      const day = container.querySelector(".kleaf-schedule-column-head strong")?.textContent;
      unmount();
      return day;
    };

    it("starts the week on the format locale's first day", async () => {
      expect(await firstColumnDay("de-DE")).toMatch(/^Mo\./);
      expect(await firstColumnDay("el-GR")).toMatch(/^Δευ/);
      expect(await firstColumnDay("en-US")).toMatch(/^Sun/);
    });
  });
});
