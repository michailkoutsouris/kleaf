import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import ClosureDialog from "./ClosureDialog";
import type { Personnel } from "@/features/personnel/personnel-storage";
import type { StaffAvailabilityRecord } from "./staff-availability-storage";
import { holdToConfirm } from "@/test/hold-to-confirm";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

/**
 * The local service: `overlapping` are the appointments any time off falls on,
 * and a save echoes what it was sent. Returns what the dialog sent to an RPC.
 */
function serve(overlapping: unknown[] = []) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("staffAvailability.listOverlappingAppointments")) return Response.json(overlapping);
    if (url.endsWith("staffAvailability.upsertStaffAvailability")) return Response.json({ ...closure, ...JSON.parse(String(init?.body)) });
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return (rpc: string) => fetchMock.mock.calls.filter(([url]) => url === `/api/rpc/${rpc}`).map(([, init]) => JSON.parse(String(init?.body)));
}

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;

afterEach(() => queryClient.clear());

const person = (id: string, firstName: string) =>
  ({ id, publicId: id, firstName, lastName: "Staff", fullName: `${firstName} Staff`, employmentType: "full_time", employmentStatus: "active", createdAt: 0 }) as Personnel;
const personnel = [person("PER-MARIA001", "Maria"), person("PER-ELENI001", "Eleni")];

const closure: StaffAvailabilityRecord = {
  id: "SAV-1",
  version: 2,
  personnelIds: ["PER-MARIA001"],
  everyone: false,
  kind: "off",
  startDate: "2030-07-22",
  endDate: "2030-07-22",
  allDay: true,
  startTime: null,
  endTime: null,
  recurrence: null,
  notes: null,
  createdAt: 0,
  updatedAt: null,
};

const pickStaff = async (user: ReturnType<typeof userEvent.setup>, ...names: string[]) => {
  await user.click(screen.getByRole("combobox", { name: /Staff members/ }));
  const list = screen.getByRole("listbox", { name: /Staff members/ });
  for (const name of names) await user.click(within(list).getByRole("option", { name }));
  await user.keyboard("{Escape}");
};

describe("ClosureDialog", () => {
  it("saves one entry for several staff members", async () => {
    const user = userEvent.setup();
    const sent = serve();
    render(<ClosureDialog open onClose={vi.fn()} closure={closure} personnel={personnel} />, { wrapper });

    await pickStaff(user, "Eleni Staff");
    expect(screen.getByRole("combobox", { name: /Staff members/ })).toHaveTextContent("Maria Staff, Eleni Staff");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(sent("staffAvailability.upsertStaffAvailability")).toEqual([
        expect.objectContaining({ id: "SAV-1", expectedVersion: 2, personnelIds: ["PER-MARIA001", "PER-ELENI001"], everyone: false }),
      ]),
    );
  });

  it("hides a deleted staff member still on a shared entry, and keeps them on it when saved", async () => {
    const user = userEvent.setup();
    const sent = serve();
    render(<ClosureDialog open onClose={vi.fn()} closure={{ ...closure, personnelIds: ["PER-GONE0001", "PER-MARIA001"] }} personnel={personnel} />, {
      wrapper,
    });

    expect(screen.getByRole("combobox", { name: /Staff members/ })).toHaveTextContent(/^Maria Staff$/);
    await pickStaff(user, "Eleni Staff");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(sent("staffAvailability.upsertStaffAvailability")).toEqual([
        expect.objectContaining({ personnelIds: ["PER-GONE0001", "PER-MARIA001", "PER-ELENI001"] }),
      ]),
    );
  });

  it("saves time off for everyone, which stands alone", async () => {
    const user = userEvent.setup();
    const sent = serve();
    render(<ClosureDialog open onClose={vi.fn()} closure={closure} personnel={personnel} />, { wrapper });

    await pickStaff(user, "Everyone");
    expect(screen.getByRole("combobox", { name: /Staff members/ })).toHaveTextContent(/^Everyone$/);
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(sent("staffAvailability.upsertStaffAvailability")).toEqual([expect.objectContaining({ personnelIds: [], everyone: true })]),
    );
  });

  it("asks for a staff member, or everyone", async () => {
    const user = userEvent.setup();
    const sent = serve();
    render(<ClosureDialog open onClose={vi.fn()} closure={closure} personnel={personnel} />, { wrapper });

    await pickStaff(user, "Maria Staff");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Choose a staff member before saving the closure.")).toBeInTheDocument();
    expect(sent("staffAvailability.upsertStaffAvailability")).toEqual([]);
  });

  it("lists the appointments the time off falls on, and still saves when held", async () => {
    const user = userEvent.setup();
    const sent = serve([
      { id: "APT-1", personnelId: "PER-MARIA001", customerName: "Morning Client", scheduledStart: "2030-07-22T09:00", scheduledEnd: "2030-07-22T10:00" },
    ]);
    render(<ClosureDialog open onClose={vi.fn()} closure={closure} personnel={personnel} />, { wrapper });

    await user.click(screen.getByRole("button", { name: "Save" }));

    const warning = await screen.findByRole("alertdialog", { name: "Appointments during this closure" });
    expect(sent("staffAvailability.listOverlappingAppointments")).toEqual([
      expect.objectContaining({ personnelIds: ["PER-MARIA001"], kind: "off", allDay: true }),
    ]);
    expect(within(warning).getByText("Morning Client")).toBeInTheDocument();
    expect(within(warning).getByText(/Maria Staff/)).toBeInTheDocument();
    expect(sent("staffAvailability.upsertStaffAvailability")).toEqual([]);

    await holdToConfirm(within(warning).getByRole("button", { name: "Hold to save" }));
    await waitFor(() =>
      expect(sent("staffAvailability.upsertStaffAvailability")).toEqual([expect.objectContaining({ id: "SAV-1", personnelIds: ["PER-MARIA001"] })]),
    );
    // Holding saves what was checked: it does not look again.
    expect(sent("staffAvailability.listOverlappingAppointments")).toHaveLength(1);
  });
});
