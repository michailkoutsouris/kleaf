import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    authResolution: "unauthenticated",
    completeAuthBootstrap: vi.fn(),
  }),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signUp: {
      email: vi.fn(),
    },
  },
}));

vi.mock("@/lib/turnstile", () => ({
  CAPTCHA_ENABLED: false,
  executeTurnstileInvisible: vi.fn().mockResolvedValue("mock-token"),
}));

describe("Signup placeholders", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_TURNSTILE_ENABLED", "false");
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "");
    localStorage.clear();
  });

  it("localizes the example placeholders", async () => {
    localStorage.setItem("language", "el");

    const { default: Signup } = await import("@/pages/Signup");

    render(
      <MemoryRouter>
        <Signup />
      </MemoryRouter>,
    );

    expect(screen.getByPlaceholderText("π.χ. Αλέξης")).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("π.χ. Παπαδόπουλος"),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("π.χ. user@example.com"),
    ).toBeInTheDocument();
  });
});
