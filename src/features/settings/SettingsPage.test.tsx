import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SettingsPage from "./SettingsPage";
import { queryClient } from "@/lib/query-client";
import { businessWrapper } from "@/test/business";

import presetFile from "../../../data/country-presets.json";

/** The local service: settings.getSettings answers `settings`, no profile is saved yet; every request is kept in `sent`. */
let settings: Record<string, unknown> = {};
let sent: Array<{ url: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push({ url, args: JSON.parse(String(init.body)) });
      return Response.json(url.endsWith("/settings.getSettings") ? settings : url.endsWith("/businessProfile.saveBusinessProfile") ? { version: 1 } : null);
    }),
  );
});
afterEach(() => queryClient.clear());

/** The settings page at `path`, for a business in `country`. */
const renderPage = (country: string | null, path = "/settings/organization") => {
  const Business = businessWrapper({ country });
  return render(
    <QueryClientProvider client={queryClient}>
      <Business>
        <MemoryRouter initialEntries={[path]}>
          <SettingsPage />
        </MemoryRouter>
      </Business>
    </QueryClientProvider>,
  );
};

describe("Business profile settings", () => {
  it("has no tax-number lookup and saves every issuer field exactly as typed", async () => {
    const user = userEvent.setup({ delay: null }); // eleven typed fields: no timer between keystrokes, so a busy suite stays under the timeout
    // A Greek business: its preset names the tax ID, and setup copied its GEMI registry into the settings.
    settings = { baseRegisterAmount: 100, currency: "EUR", country: "GR", businessRegistry: presetFile.presets.GR.businessRegistry, version: 1 };
    renderPage("GR");
    await screen.findByRole("textbox", { name: "GEMI number" });
    // The fields are editable at once; Save is enabled by the first change.
    expect(screen.getByRole("button", { name: "Save Business profile" })).toBeDisabled();

    const typed = {
      companyName: ["Company Name", "Example Trading Ltd"],
      taxId: ["Tax ID (AFM)", "123456783"],
      taxOffice: ["Tax Office", "Athens A'"],
      gemiNumber: ["GEMI number", "000000000000"],
      gemiOffice: ["Competent GEMI service", "Athens Chamber"],
      businessProfession: ["Business Profession", "Wholesale of hardware"],
      street: ["Street", "Ermou"],
      streetNumber: ["Street Number", "42A"],
      city: ["City", "Athens"],
      postalCode: ["Postal code", "105 63"],
      region: ["Region", "Attica"],
    } as const;
    for (const [label, value] of Object.values(typed)) {
      await user.type(screen.getByRole("textbox", { name: label }), value);
    }

    expect(screen.queryByRole("button", { name: /look ?up|fetch|search|registry/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save Business profile" }));

    // A profile saved for the first time names no version; nothing is looked up anywhere but the local service.
    await waitFor(() =>
      expect(sent.find(({ url }) => url === "/api/rpc/businessProfile.saveBusinessProfile")?.args).toEqual({
        ...Object.fromEntries(Object.entries(typed).map(([field, [, value]]) => [field, value])),
        clientMutationId: expect.any(String),
      }),
    );
    expect(sent.every(({ url }) => url.startsWith("/api/rpc/"))).toBe(true);
  });

  it("asks for registry fields only where the business file's settings name a registry, in their wording", async () => {
    settings = { baseRegisterAmount: 100, currency: "EUR", country: "DE", businessRegistry: null, version: 1 };
    const { unmount } = renderPage("DE");
    expect(await screen.findByRole("textbox", { name: "VAT ID (USt-IdNr.)" })).toBeInTheDocument();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByRole("textbox", { name: /GEMI/ })).not.toBeInTheDocument();
    unmount();
    queryClient.clear();

    settings = { ...settings, businessRegistry: { number: { label: { en: "Register number" } }, office: { label: { en: "Register court" } } } };
    renderPage("DE");
    expect(await screen.findByRole("textbox", { name: "Register number" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Register court" })).toBeInTheDocument();
  });
});

describe("Business country", () => {
  it("shows the country chosen at setup beside its business currency", async () => {
    settings = { baseRegisterAmount: 100, currency: "CHF", country: "OTHER", timeZone: "Europe/Zurich", version: 1 };
    const { unmount } = renderPage("OTHER");

    await waitFor(() => expect(screen.getByRole("textbox", { name: "Business country" })).toHaveValue("Other"));
    expect(screen.getByRole("combobox", { name: "Business currency" })).toHaveTextContent("CHF");
    unmount();
    queryClient.clear();

    settings = { ...settings, currency: "EUR", country: "GR" };
    renderPage("GR");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Business country" })).toHaveValue("Greece"));
  });
});

describe("Settings sections bar", () => {
  it("switches the active settings panel", async () => {
    renderPage(null);
    const bar = screen.getByRole("tablist", { name: "Settings sections" });
    await userEvent.click(within(bar).getByRole("tab", { name: "Documents and taxes" }));
    expect(within(bar).getByRole("tab", { name: "Documents and taxes" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("About from a link", () => {
  it("selects the inline About tab the address names", async () => {
    renderPage(null, "/settings/organization?tab=about");
    expect(screen.getByRole("tablist")).toHaveAttribute("aria-orientation", "vertical");
    expect(screen.getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
    const about = screen.getByRole("tabpanel", { name: "About" });
    expect(within(about).getByRole("button", { name: "Report an issue" })).toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: /^Business$/ }));
    expect(about).not.toBeVisible();
  });
});
