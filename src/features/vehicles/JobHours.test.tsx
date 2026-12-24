import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import { toast } from "@/lib/toast";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";
import { JobHoursDialog } from "./JobHoursDialog";
import { JobHoursTab } from "./JobHoursTab";
import RepairOrdersTable from "./RepairOrdersTable";
import type { JobHoursRecord, RepairOrderRecord, VehicleRecord } from "./vehicles-storage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const vehicle = { id: "VEH-1", publicId: "VEH-1", make: "Toyota", model: "Corolla", licensePlate: "ABX-1234" } as VehicleRecord;
const order = (more: Partial<RepairOrderRecord> = {}) =>
  ({
    id: "ROR-1", publicId: "ROR-1", vehicleId: "VEH-1", technicianId: "PER-1", status: "in_progress", openedAt: "2026-12-01", version: 1,
    items: [{ lineType: "labor", quantity: 2 }, { lineType: "part", quantity: 9 }, { lineType: "labor", quantity: 0.5 }],
    ...more,
  }) as RepairOrderRecord;
const entry = (more: Partial<JobHoursRecord> = {}): JobHoursRecord => ({
  id: "JHR-1", repairOrderId: "ROR-1", vehicleId: "VEH-1", personnelId: "PER-1", personName: "Nikos Mastoras", date: "2026-12-23", hours: 1.5, notes: null, createdAt: 1, updatedAt: 1, version: 3, ...more,
});
const maria = entry({ id: "JHR-2", personnelId: "PER-2", personName: "Maria Papadaki", hours: 0.75, notes: "Axle" });
const person = (id: string, fullName: string) => ({ id, publicId: id, fullName, employmentStatus: "active" as const });

let service: ReturnType<typeof serveRpc>;
let stored: JobHoursRecord[];
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z"), toFake: ["Date"] });
  stored = [entry(), maria];
  service = serveRpc({
    "personnel.listPersonnel": [person("PER-1", "Nikos Mastoras"), person("PER-2", "Maria Papadaki")],
    "repairOrders.listJobHours": () => stored,
    "repairOrders.upsertJobHours": ({ id, hours, date }) => entry({ id: id ?? "JHR-9", hours, date }),
    "repairOrders.deleteJobHours": { success: true },
    "entities.deleteAnalyze": { blockers: [], manual: [], cascadeable: [] },
  });
});
afterEach(() => void vi.useRealTimers());

const hoursField = () => screen.getByLabelText(/^Hours/, { selector: "input" });
const settled = () => waitFor(() => expect(queryClient.isFetching()).toBe(0));

describe("the hours of one order", () => {
  const open = async (more: Partial<RepairOrderRecord> = {}) => {
    renderInApp(<JobHoursDialog open onClose={() => undefined} order={order(more)} vehicles={[vehicle]} />);
    await screen.findByRole("cell", { name: "Maria Papadaki" });
    await settled();
  };

  it("shows what was worked against what its labour lines bill, and records more for its technician today", async () => {
    const user = userEvent.setup();
    await open();
    expect(service.sent("repairOrders.listJobHours")).toEqual([{ repairOrderId: "ROR-1" }]);
    expect(screen.getByText("Worked hours").parentElement).toHaveTextContent("2.25h");
    expect(screen.getByText("Billed hours").parentElement).toHaveTextContent("2.5h");

    // No time is no entry, and a day has an end.
    const save = screen.getByRole("button", { name: "Record hours" });
    await user.click(save);
    expect(await screen.findByText("Hours are required")).toBeInTheDocument();
    await user.type(hoursField(), "25");
    await user.click(save);
    expect(await screen.findByText("A day has 24 hours at most")).toBeInTheDocument();
    await user.clear(hoursField());
    await user.type(hoursField(), "3");
    await user.click(save);
    expect(await service.firstSent("repairOrders.upsertJobHours")).toMatchObject({ repairOrderId: "ROR-1", personnelId: "PER-1", date: "2026-12-24", hours: 3 });
    // Ready for the next one, with nothing a second press would record again.
    await waitFor(() => expect(hoursField()).toHaveValue(null));
  });

  it("corrects an entry at the version it was read at, and starts anew when that one is deleted", async () => {
    const user = userEvent.setup();
    await open();
    const row = screen.getByRole("row", { name: /Maria Papadaki/ });
    await user.click(within(row).getByRole("button", { name: "Edit hours" }));
    expect(hoursField()).toHaveValue(0.75);
    await user.clear(hoursField());
    await user.type(hoursField(), "1");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await service.firstSent("repairOrders.upsertJobHours")).toMatchObject({ id: "JHR-2", expectedVersion: 3, personnelId: "PER-2", date: "2026-12-23", hours: 1, notes: "Axle" });

    await waitFor(() => expect(hoursField()).toHaveValue(null));
    await user.click(within(row).getByRole("button", { name: "Edit hours" }));
    await user.click(within(row).getByRole("button", { name: "Delete hours" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Delete hours" });
    await holdToConfirm(await within(confirm).findByRole("button", { name: "Hold to delete" }));
    expect(await service.firstSent("repairOrders.deleteJobHours")).toMatchObject({ id: "JHR-2" });
    await waitFor(() => expect(hoursField()).toHaveValue(null));
  });

  it("calls everyone as the rest of the app does: by the name they prefer", async () => {
    const user = userEvent.setup();
    service.answer({ "personnel.listPersonnel": [{ ...person("PER-1", "Nikolaos Mastoras"), preferredName: "Nikos" }, person("PER-2", "Maria Papadaki")] });
    stored = [entry({ personName: "Nikolaos Mastoras" }), maria];
    await open();
    expect(screen.getByRole("combobox", { name: /^Person/ })).toHaveTextContent("Nikos");
    expect(screen.getByRole("cell", { name: "Nikos" })).toBeInTheDocument();
    await user.type(hoursField(), "3");
    await user.click(screen.getByRole("button", { name: "Record hours" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("Nikos · Dec 24, 2026") })));
    await user.click(within(screen.getByRole("row", { name: /Nikos/ })).getByRole("button", { name: "Delete hours" }));
    expect(await screen.findByRole("alertdialog", { name: "Delete hours" })).toHaveTextContent("Nikos · Dec 23, 2026");
  });

  it("only lists them on a cancelled order", async () => {
    await open({ status: "cancelled" });
    expect(screen.queryByRole("button", { name: "Record hours" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit hours" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Delete hours" })).toHaveLength(2);
  });

  it("opens from the order's menu, also once it is invoiced, when the order itself is not deleted any more", async () => {
    const user = userEvent.setup();
    renderInApp(
      <MemoryRouter>
        <RepairOrdersTable repairOrders={[order({ status: "invoiced" })]} vehicles={[vehicle]} onEdit={vi.fn()} />
      </MemoryRouter>,
    );
    await settled();
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(screen.getByRole("menuitem", { name: "Delete repair order" })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("menuitem", { name: "Job hours" }));
    const dialog = await screen.findByRole("dialog", { name: "Job hours" });
    expect(dialog).toHaveTextContent("ROR-1 · Toyota Corolla");
    expect(within(dialog).getByRole("button", { name: "Record hours" })).toBeInTheDocument();
  });
});

describe("the Job hours tab", () => {
  it("reads this month, sums the rows its filters leave, and says when a period has none", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    renderInApp(<JobHoursTab vehicles={[vehicle]} onAdd={onAdd} onEdit={vi.fn()} />);
    const row = await screen.findByRole("row", { name: /Nikos Mastoras/ });
    expect(row).toHaveTextContent("ROR-1");
    expect(row).toHaveTextContent("Toyota Corolla");
    expect(row).toHaveTextContent("1.5h");
    expect(service.sent("repairOrders.listJobHours")).toEqual([{ from: "2026-12-01", to: "2026-12-31" }]);
    expect(screen.getByText(/^Total/)).toHaveTextContent("2.25h");

    await user.click(within(screen.getByRole("toolbar")).getByRole("button", { name: /Person/ }));
    await user.click(await screen.findByRole("option", { name: /Maria Papadaki/ }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByText(/^Total/)).toHaveTextContent("0.75h"));

    stored = [];
    await user.click(screen.getByRole("button", { name: "Last month" }));
    expect(await screen.findByText("No hours recorded in this period")).toBeInTheDocument();
    expect(service.sent("repairOrders.listJobHours").at(-1)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    await user.click(screen.getByRole("button", { name: "Record hours" }));
    expect(onAdd).toHaveBeenCalled();
  });

  it("still says whom it is filtered by in a period without their hours, and finds a person by either name", async () => {
    const user = userEvent.setup();
    service.answer({ "personnel.listPersonnel": [{ ...person("PER-1", "Nikolaos Mastoras"), preferredName: "Nikos" }, person("PER-2", "Maria Papadaki")] });
    stored = [entry({ personName: "Nikolaos Mastoras" }), maria];
    renderInApp(<JobHoursTab vehicles={[vehicle]} onAdd={vi.fn()} onEdit={vi.fn()} />);
    await screen.findByRole("cell", { name: "Nikos" });
    const filter = () => within(screen.getByRole("toolbar")).getByRole("button", { name: /^Person/ });
    await user.click(filter());
    await user.click(await screen.findByRole("option", { name: /Maria Papadaki/ }));
    await user.keyboard("{Escape}");
    stored = [entry({ personName: "Nikolaos Mastoras", date: "2026-11-05" })];
    await user.click(screen.getByRole("button", { name: "Last month" }));
    await waitFor(() => expect(screen.getByText(/^Total/)).toHaveTextContent(/: ?0h/));
    expect(filter()).toHaveTextContent("Maria Papadaki");

    await user.click(screen.getByRole("button", { name: "Clear all" }));
    await user.click(screen.getByRole("button", { name: "Search" }));
    for (const name of ["Nikolaos", "Nikos"]) {
      const field = screen.getByPlaceholderText(/Search/);
      await user.clear(field);
      await user.type(field, name);
      expect(await screen.findByRole("cell", { name: "Nikos" })).toBeInTheDocument();
    }
  });

  it("records hours on an order picked by its vehicle, for its technician unless someone else is picked", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderInApp(<JobHoursDialog open onClose={onClose} orders={[order(), order({ id: "ROR-2", publicId: "ROR-2", status: "cancelled" })]} vehicles={[vehicle]} />);
    await settled();
    await user.click(screen.getByRole("button", { name: "Record hours" }));
    expect(await screen.findByText("Repair order is required")).toBeInTheDocument();
    expect(screen.getByText("A person is required")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: /^Repair order/ }));
    // The cancelled one takes no hours.
    expect(screen.getAllByRole("option")).toHaveLength(1);
    await user.click(screen.getByRole("option", { name: /Toyota Corolla/ }));
    expect(screen.getByRole("combobox", { name: /^Person/ })).toHaveTextContent("Nikos Mastoras");
    await user.type(hoursField(), "1.25");
    await user.click(screen.getByRole("button", { name: "Record hours" }));
    expect(await service.firstSent("repairOrders.upsertJobHours")).toMatchObject({ repairOrderId: "ROR-1", personnelId: "PER-1", date: "2026-12-24", hours: 1.25 });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  describe("the person", () => {
    const vehicles = [vehicle, { ...vehicle, id: "VEH-2", publicId: "VEH-2", make: "Ford", model: "Transit" }, { ...vehicle, id: "VEH-3", publicId: "VEH-3", model: "Yaris" }];
    const orders = [
      order(),
      order({ id: "ROR-2", publicId: "ROR-2", vehicleId: "VEH-2", technicianId: "PER-2" }),
      order({ id: "ROR-3", publicId: "ROR-3", vehicleId: "VEH-3", technicianId: null }),
    ];
    const field = () => screen.getByRole("combobox", { name: /^Person/ });
    const pick = async (user: ReturnType<typeof userEvent.setup>, label: RegExp, option: RegExp) => {
      await user.click(screen.getByRole("combobox", { name: label }));
      await user.click(await screen.findByRole("option", { name: option }));
    };

    it("follows the picked order's technician until someone is picked by hand", async () => {
      const user = userEvent.setup();
      renderInApp(<JobHoursDialog open onClose={vi.fn()} orders={orders} vehicles={vehicles} />);
      await settled();
      const save = screen.getByRole("button", { name: "Record hours" });
      await user.click(save);
      expect(await screen.findByText("A person is required")).toBeInTheDocument();
      // An order without a technician fills nobody in, so it is still said.
      await pick(user, /^Repair order/, /Yaris/);
      expect(screen.getByText("A person is required")).toBeInTheDocument();
      await pick(user, /^Repair order/, /Corolla/);
      expect(field()).toHaveTextContent("Nikos Mastoras");
      expect(screen.queryByText("A person is required")).toBeNull();
      await pick(user, /^Repair order/, /Transit/);
      expect(field()).toHaveTextContent("Maria Papadaki");
      await user.type(hoursField(), "1");
      await user.click(save);
      expect(await service.firstSent("repairOrders.upsertJobHours")).toMatchObject({ repairOrderId: "ROR-2", personnelId: "PER-2", hours: 1 });

      await pick(user, /^Person/, /Nikos/);
      await pick(user, /^Repair order/, /Corolla/);
      await pick(user, /^Repair order/, /Transit/);
      expect(field()).toHaveTextContent("Nikos Mastoras");
    });

    it("of an entry moved to the order it was meant for stays who worked it", async () => {
      const user = userEvent.setup();
      renderInApp(<JobHoursDialog open onClose={vi.fn()} orders={orders} entry={entry()} vehicles={vehicles} />);
      await settled();
      await pick(user, /^Repair order/, /Transit/);
      expect(field()).toHaveTextContent("Nikos Mastoras");
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      expect(await service.firstSent("repairOrders.upsertJobHours")).toMatchObject({ id: "JHR-1", repairOrderId: "ROR-2", personnelId: "PER-1" });
    });
  });
});
