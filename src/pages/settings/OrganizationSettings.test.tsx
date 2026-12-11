import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

// The business country the component sees; a test sets it.
const business = vi.hoisted(() => ({ country: null as string | null }));
vi.mock("@/context/BusinessContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/context/BusinessContext")>();
  return { ...actual, useBusiness: () => actual.businessOf({ country: business.country }) };
});
import OrganizationSettings from "@/pages/settings/OrganizationSettings";

import presetFile from "../../../data/country-presets.json";

const saveBusinessProfileMock = vi.fn();
const saved = vi.hoisted(() => ({ settings: undefined as Record<string, unknown> | undefined }));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (name: unknown) => ({ data: String(name) === "settings.getSettings" ? saved.settings : undefined }),
}));

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

vi.mock("@/lib/settings-storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings-storage")>()),
  saveBusinessProfile: (...args: unknown[]) => saveBusinessProfileMock(...args),
}));

// The other settings cards read their own data; this test is about the profile.
vi.mock("@/components/settings/PaymentSettingsCard", () => ({ PaymentSettingsCard: () => null }));
vi.mock("@/components/settings/ProcurementSettingsCard", () => ({ ProcurementSettingsCard: () => null }));

describe("Business profile settings", () => {
  it("has no tax-number lookup and saves every issuer field exactly as typed", async () => {
    const user = userEvent.setup({ delay: null }); // eleven typed fields: no timer between keystrokes, so a busy suite stays under the timeout
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    saveBusinessProfileMock.mockResolvedValue({ version: 1 });
    // A Greek business: its preset names the tax ID, and setup copied its GEMI registry into the settings.
    business.country = "GR";
    saved.settings = { baseRegisterAmount: 100, currency: "EUR", country: "GR", businessRegistry: presetFile.presets.GR.businessRegistry, version: 1 };

    render(
      <MemoryRouter>
        <OrganizationSettings />
      </MemoryRouter>,
    );
    // The fields are editable at once; Save is enabled by the first change.
    expect(screen.getByRole("button", { name: "Save details" })).toBeDisabled();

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
    await user.click(screen.getByRole("button", { name: "Save details" }));

    expect(saveBusinessProfileMock).toHaveBeenCalledWith(
      Object.fromEntries(Object.entries(typed).map(([field, [, value]]) => [field, value])),
      0,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    business.country = null;
    saved.settings = undefined;
  });

  it("asks for registry fields only where the business file's settings name a registry, in their wording", () => {
    business.country = "DE";
    saved.settings = { baseRegisterAmount: 100, currency: "EUR", country: "DE", businessRegistry: null, version: 1 };
    const { unmount } = render(
      <MemoryRouter>
        <OrganizationSettings />
      </MemoryRouter>,
    );
    expect(screen.getByRole("textbox", { name: "VAT ID (USt-IdNr.)" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /GEMI/ })).not.toBeInTheDocument();
    unmount();

    saved.settings = { ...saved.settings, businessRegistry: { number: { label: { en: "Register number" } }, office: { label: { en: "Register court" } } } };
    render(
      <MemoryRouter>
        <OrganizationSettings />
      </MemoryRouter>,
    );
    expect(screen.getByRole("textbox", { name: "Register number" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Register court" })).toBeInTheDocument();
    business.country = null;
    saved.settings = undefined;
  });
});

describe("Business country", () => {
  it("shows the country chosen at setup beside its business currency", async () => {
    saved.settings = { baseRegisterAmount: 100, currency: "CHF", country: "OTHER", timeZone: "Europe/Zurich", version: 1 };
    const { unmount } = render(
      <MemoryRouter>
        <OrganizationSettings />
      </MemoryRouter>,
    );

    expect(screen.getByRole("textbox", { name: "Business country" })).toHaveValue("Other");
    expect(document.getElementById("organizationCurrency")).toHaveTextContent("CHF");
    unmount();

    saved.settings = { ...saved.settings, currency: "EUR", country: "GR" };
    render(
      <MemoryRouter>
        <OrganizationSettings />
      </MemoryRouter>,
    );
    expect(screen.getByRole("textbox", { name: "Business country" })).toHaveValue("Greece");
  });
});

describe("Settings sections bar", () => {
  it("switches the active settings panel", async () => {
    render(
      <MemoryRouter>
        <OrganizationSettings />
      </MemoryRouter>,
    );
    const bar = screen.getByRole("tablist", { name: "Settings sections" });
    await userEvent.click(within(bar).getByRole("tab", { name: "Documents and taxes" }));
    expect(within(bar).getByRole("tab", { name: "Documents and taxes" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("About from a link", () => {
  it("selects the inline About tab the address names", async () => {
    render(
      <MemoryRouter initialEntries={["/settings/organization?tab=about"]}>
        <OrganizationSettings />
      </MemoryRouter>,
    );
    expect(screen.getByRole("tablist")).toHaveAttribute("aria-orientation", "vertical");
    expect(screen.getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
    const about = screen.getByRole("tabpanel", { name: "About" });
    expect(within(about).getByRole("button", { name: "Report an issue" })).toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: /^Business$/ }));
    expect(about).not.toBeVisible();
  });
});
