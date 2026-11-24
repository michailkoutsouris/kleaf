import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const authState = {
  authResolution: "unauthenticated",
  isAuthenticated: false,
  hasOrganization: false,
  loading: false,
};

const showLoaderMock = vi.fn();
const hideLoaderMock = vi.fn();

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => authState,
}));

vi.mock("@/context/UniversalLoaderContext", () => ({
  useUniversalLoader: () => ({
    showLoader: showLoaderMock,
    hideLoader: hideLoaderMock,
  }),
}));

import OnboardingGate from "@/components/OnboardingGate";

const renderWithRouter = (initialPath: string, children: ReactNode) => {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/login" element={<div>login page</div>} />
        <Route path="/dashboard" element={<div>dashboard page</div>} />
        <Route path="/onboarding/organization" element={children} />
        <Route path="/protected" element={children} />
      </Routes>
    </MemoryRouter>,
  );
};

describe("OnboardingGate", () => {
  beforeEach(() => {
    authState.authResolution = "unauthenticated";
    authState.isAuthenticated = false;
    authState.hasOrganization = false;
    authState.loading = false;
    showLoaderMock.mockReset();
    hideLoaderMock.mockReset();
  });

  it("shows global bootstrap loader while session auth is resolving", async () => {
    authState.authResolution = "resolving";
    authState.loading = true;

    renderWithRouter(
      "/protected",
      <OnboardingGate>
        <div>protected content</div>
      </OnboardingGate>,
    );

    expect(screen.queryByText("protected content")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(showLoaderMock).toHaveBeenCalledWith("auth-bootstrap");
    });
    expect(hideLoaderMock).not.toHaveBeenCalledWith("auth-bootstrap");
  });

  it("redirects unauthenticated users to /login", async () => {
    renderWithRouter(
      "/protected",
      <OnboardingGate>
        <div>protected content</div>
      </OnboardingGate>,
    );

    expect(await screen.findByText("login page")).toBeInTheDocument();
  });

  it("redirects onboarded users away from onboarding route", async () => {
    authState.authResolution = "authenticated";
    authState.isAuthenticated = true;
    authState.hasOrganization = true;

    renderWithRouter(
      "/onboarding/organization",
      <OnboardingGate>
        <div>onboarding content</div>
      </OnboardingGate>,
    );

    expect(await screen.findByText("dashboard page")).toBeInTheDocument();
  });

  it("renders protected children for authenticated users", () => {
    authState.authResolution = "authenticated";
    authState.isAuthenticated = true;

    renderWithRouter(
      "/protected",
      <OnboardingGate>
        <div>protected content</div>
      </OnboardingGate>,
    );

    expect(screen.getByText("protected content")).toBeInTheDocument();
  });

  it("clears bootstrap loader once loading ends", async () => {
    authState.authResolution = "resolving";
    authState.loading = true;

    const { rerender } = renderWithRouter(
      "/protected",
      <OnboardingGate>
        <div>protected content</div>
      </OnboardingGate>,
    );

    await waitFor(() => {
      expect(showLoaderMock).toHaveBeenCalledWith("auth-bootstrap");
    });

    authState.authResolution = "unauthenticated";
    authState.loading = false;

    rerender(
      <MemoryRouter initialEntries={["/protected"]}>
        <Routes>
          <Route path="/login" element={<div>login page</div>} />
          <Route path="/dashboard" element={<div>dashboard page</div>} />
          <Route
            path="/protected"
            element={
              <OnboardingGate>
                <div>protected content</div>
              </OnboardingGate>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(hideLoaderMock).toHaveBeenCalledWith("auth-bootstrap");
    });
  });
});
