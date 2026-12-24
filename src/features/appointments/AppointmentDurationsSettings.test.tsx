import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { AppointmentDurationsSettings } from "./AppointmentDurationsSettings";
import type { StoreCatalogItem } from "@/features/products-services/catalog-storage";
import { serveRpc } from "@/test/service";

const toast = vi.fn();
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

const oilChange = {
  id: "PSV-1",
  version: 1,
  customName: "Oil change",
  categoryLabel: "Service",
  isActive: true,
  appointmentDurationMinutes: 45,
} as StoreCatalogItem;

describe("appointment durations", () => {
  it("saves the appointment topic durations that changed, and only those", async () => {
    const user = userEvent.setup();
    // The local service: a catalog save echoes what it was sent.
    const service = serveRpc({ "catalog.upsertCatalogItem": (args) => args as never });
    const tyres = { ...oilChange, id: "PSV-2", customName: "Tyres" } as StoreCatalogItem;
    render(<AppointmentDurationsSettings services={[oilChange, tyres]} />);

    expect(screen.getByRole("heading", { name: "Appointment durations" })).toBeInTheDocument();
    const minutes = screen.getByRole("spinbutton", { name: "Duration of Oil change in minutes" });
    fireEvent.change(minutes, { target: { value: "60" } });
    await user.click(screen.getByRole("button", { name: "Save durations" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Appointment durations saved" })));
    expect(service.calls()).toEqual(["catalog.upsertCatalogItem"]);
    expect(service.sent("catalog.upsertCatalogItem")).toEqual([expect.objectContaining({ id: "PSV-1", appointmentDurationMinutes: 60 })]);
  });
});
