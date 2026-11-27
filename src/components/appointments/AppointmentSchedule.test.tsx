import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AppointmentSchedule } from "@/components/appointments/AppointmentSchedule";
import { setFormatOverride } from "@/lib/formats";
import type { LocationRecord } from "@/lib/locations-storage";
import type { Personnel } from "@/lib/storage";

const personnel: Personnel = {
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
  isActive: true,
  createdAt: "2026-07-15",
  updatedAt: "2026-07-15",
};

const location: LocationRecord = {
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
  isActive: true,
  createdAt: Date.now(),
  updatedAt: null,
};

const secondPersonnel: Personnel = {
  ...personnel,
  id: "PER-SECOND",
  firstName: "Maria",
  lastName: "Manager",
  fullName: "Maria Manager",
  preferredName: "Maria",
  calendarColor: "#0f766e",
};

const renderSchedule = () =>
  render(
    <AppointmentSchedule
      appointments={[]}
      personnel={[personnel, secondPersonnel]}
      services={[]}
      locations={[location]}
      onEdit={() => undefined}
      onEditClosure={() => undefined}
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
        "h-[calc(var(--control-h)-0.375rem)]",
        "w-[calc(var(--control-h)-0.375rem)]",
        "rounded-md",
        "p-0",
      );
      expect(toggle).not.toHaveClass("h-9", "px-3");
      expect(toggle.querySelector("svg")).toHaveClass("h-4", "w-4");
    }
    for (const label of ["Schedule interaction mode", "Schedule views"]) {
      const group = screen.getByRole("radiogroup", { name: label });
      expect(group).toHaveClass(
        "h-[var(--control-h)]",
        "rounded-lg",
        "bg-secondary/50",
        "p-0.5",
      );
      expect(group).not.toHaveClass("border", "border-border");
      expect(group.querySelector('[aria-hidden="true"]')).toHaveClass(
        "absolute",
        "rounded-md",
        "bg-background",
        "shadow-sm",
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
    expect(container.querySelector(".korvin-schedule-navigation")).not.toBeNull();
    expect(container.querySelector(".korvin-schedule-location-control")).not.toBeNull();
    expect(container.querySelector(".korvin-schedule-view-toggle")).not.toBeNull();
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
      ".korvin-schedule-column-body",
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
    expect(quickCreate).toHaveStyle("--staff-color: #3b82f6");
  });

  describe("week view", () => {
    afterEach(() => setFormatOverride(null));

    const firstColumnDay = async (locale: string) => {
      setFormatOverride(locale);
      const { container, unmount } = renderSchedule();
      await userEvent.setup().click(screen.getByRole("radio", { name: "Week view" }));
      const day = container.querySelector(".korvin-schedule-column-head small")?.textContent;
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
