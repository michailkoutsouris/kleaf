import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LocationDialog } from "./LocationDialog";
import type { LocationRecord } from "./locations-storage";

/** The local service: a location save answers the location it saved; every request is kept in `sent`. */
let sent: Array<{ url: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const args = JSON.parse(String(init.body));
      sent.push({ url, args });
      return Response.json({ publicId: args.id ?? "LOC-TYPED001", name: args.name });
    }),
  );
});
/** The location write, once it is sent. */
const savedLocation = () => waitFor(() => sent.find(({ url }) => url === "/api/rpc/locations.upsertLocation")!.args);

describe("LocationDialog", () => {
  it("saves an address typed by hand exactly as typed, with no suggestions", async () => {
    const user = userEvent.setup();
    render(<LocationDialog open onClose={vi.fn()} />);

    await user.type(screen.getByRole("textbox", { name: /name/i }), "North Depot");
    await user.type(screen.getByRole("textbox", { name: "Address" }), "Unit 3, Harbour Road");
    await user.type(screen.getByRole("textbox", { name: "City" }), "Patras");
    await user.type(screen.getByRole("textbox", { name: "Postal code" }), "263 33");
    await user.type(screen.getByRole("textbox", { name: "Region" }), "Western Greece");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /create location/i }));

    expect(await savedLocation()).toMatchObject({
      address: "Unit 3, Harbour Road",
      city: "Patras",
      postalCode: "263 33",
      region: "Western Greece",
      country: null,
    });
    // Nothing is looked up anywhere but the local service.
    expect(sent.every(({ url }) => url.startsWith("/api/rpc/"))).toBe(true);
  });

  it("makes a location the default, and shows the default as one that stays so until another is chosen", async () => {
    const user = userEvent.setup();
    const location = {
      id: "row-1",
      publicId: "LOC-STORE001",
      name: "Downtown Store",
      code: "STR-01",
      type: "store" as const,
      address: null,
      city: null,
      postalCode: null,
      region: null,
      country: null,
      phone: null,
      email: null,
      notes: null,
      isDefault: false,
      createdAt: 1,
      updatedAt: null,
    } as LocationRecord;

    const { rerender } = render(<LocationDialog open onClose={vi.fn()} location={location} />);
    const toggle = screen.getByRole("switch", { name: "Default location" });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    expect(await savedLocation()).toMatchObject({ id: "LOC-STORE001", name: "Downtown Store", isDefault: true });

    rerender(<LocationDialog open onClose={vi.fn()} location={{ ...location, isDefault: true }} />);
    expect(screen.getByRole("switch", { name: "Default location" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Default location" })).toBeDisabled();
  });
});
