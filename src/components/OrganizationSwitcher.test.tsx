import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authState = {
  organization: {
    id: "org-1",
    role: "owner",
    companyName: "Alpha SA",
    name: "Alpha SA",
    taxId: "EL123",
    slug: "alpha",
  },
  organizations: [
    {
      id: "org-1",
      role: "owner",
      companyName: "Alpha SA",
      name: "Alpha SA",
      taxId: "EL123",
      slug: "alpha",
    },
    {
      id: "org-2",
      role: "admin",
      companyName: "Beta Ltd",
      name: "Beta Ltd",
      taxId: "EL456",
      slug: "beta",
    },
  ],
  activeOrganizationId: "org-1",
  switchOrganization: vi.fn(),
};

const toastSpy = vi.fn();
const navigateSpy = vi.fn();

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => authState,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({
    toast: toastSpy,
  }),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>(
    "react-router-dom",
  );

  return {
    ...actual,
    useNavigate: () => navigateSpy,
  };
});

vi.mock("@/components/OrganizationCreateDialog", () => ({
  default: () => null,
}));

vi.mock("@/components/billing/PremiumFeatureBadge", () => ({
  PremiumFeatureBadge: () => null,
  usePremiumFeatureAccess: () => ({
    hasFeature: () => true,
    isPending: false,
  }),
}));

import OrganizationSwitcher from "@/components/OrganizationSwitcher";

describe("OrganizationSwitcher", () => {
  const initialOrganization = {
    ...authState.organization,
  };

  beforeEach(() => {
    authState.organization = {
      ...initialOrganization,
    };
    toastSpy.mockReset();
    navigateSpy.mockReset();
    authState.switchOrganization.mockReset();
    authState.switchOrganization.mockResolvedValue({ success: true });
  });

  it("renders active organization metadata", () => {
    render(<OrganizationSwitcher />);

    expect(screen.getByText("Alpha SA")).toBeInTheDocument();
    expect(screen.getByText("EL123")).toBeInTheDocument();
  });

  it("calls switchOrganization for a different org", async () => {
    const user = userEvent.setup();

    render(<OrganizationSwitcher />);

    await user.click(screen.getByRole("button", { name: /alpha sa/i }));
    await user.click(screen.getByText("Beta Ltd"));

    expect(authState.switchOrganization).toHaveBeenCalledWith("org-2");
    expect(authState.switchOrganization).toHaveBeenCalledTimes(1);
  });

  it("does not call switchOrganization when selecting the active organization label", async () => {
    const user = userEvent.setup();

    render(<OrganizationSwitcher />);

    await user.click(screen.getByRole("button", { name: /alpha sa/i }));
    await user.click(screen.getByText("Organization"));

    expect(authState.switchOrganization).not.toHaveBeenCalled();
  });

  it("shows destructive toast when switch fails", async () => {
    const user = userEvent.setup();
    authState.switchOrganization.mockResolvedValue({
      success: false,
      error: "Server unavailable",
    });

    render(<OrganizationSwitcher />);

    await user.click(screen.getByRole("button", { name: /alpha sa/i }));
    await user.click(screen.getByText("Beta Ltd"));

    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Couldn't save changes",
        description: "Server unavailable",
        variant: "destructive",
      }),
    );
  });

  it("offers settings entry for owner/admin and navigates when selected", async () => {
    const user = userEvent.setup();

    render(<OrganizationSwitcher />);

    await user.click(screen.getByRole("button", { name: /alpha sa/i }));
    await user.click(screen.getByText("Organization Settings"));

    expect(navigateSpy).toHaveBeenCalledWith("/settings/organization");
  });

  it("hides settings entry for viewer role", async () => {
    const user = userEvent.setup();
    authState.organization.role = "viewer";

    render(<OrganizationSwitcher />);

    await user.click(screen.getByRole("button", { name: /alpha sa/i }));
    expect(
      screen.queryByText("Organization Settings"),
    ).not.toBeInTheDocument();
  });
});
