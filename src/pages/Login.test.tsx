import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loginMock = vi.fn();

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    login: (...args: unknown[]) => loginMock(...args),
    isAuthenticated: false,
    refreshProfile: vi.fn(),
  }),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: {
      social: vi.fn(),
      passkey: vi.fn(),
      emailOtp: vi.fn(),
    },
    twoFactor: {
      verifyTotp: vi.fn(),
      verifyBackupCode: vi.fn(),
    },
  },
  emailOtp: {
    sendVerificationOtp: vi.fn(),
    checkVerificationOtp: vi.fn(),
    resetPassword: vi.fn(),
  },
}));

vi.mock("@/lib/turnstile", () => ({
  CAPTCHA_ENABLED: false,
  executeTurnstileInvisible: vi.fn().mockResolvedValue("mock-token"),
}));

describe("Login MFA transition", () => {
  beforeEach(() => {
    loginMock.mockReset();
    vi.resetModules();
    vi.stubEnv("VITE_TURNSTILE_ENABLED", "false");
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "");
    localStorage.clear();
    localStorage.setItem("language", "en");
    if (typeof document.elementFromPoint !== "function") {
      Object.defineProperty(document, "elementFromPoint", {
        configurable: true,
        value: () => null,
      });
    }
  });

  it("advances to the MFA form when the login result requires two-factor auth", async () => {
    loginMock.mockResolvedValue({ requireMFA: true });

    const { default: Login } = await import("@/pages/Login");

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    await waitFor(() => {
      expect(screen.getByText("Two-Factor Authentication")).toBeInTheDocument();
    });
    expect(screen.getByText("Verification Code")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Verify and Login" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Use Backup Code Instead" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to Login" })).toBeInTheDocument();
    expect(screen.getByText("or")).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "Backup Codes" }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Use Backup Code Instead" }),
    );

    const backupCodeInput = screen.getByLabelText("Backup Code");
    expect(backupCodeInput).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Use Authenticator App Instead" }),
    ).toBeInTheDocument();

    fireEvent.change(backupCodeInput, {
      target: { value: "abcd1234" },
    });
    expect(screen.getByLabelText("Backup Code")).toHaveValue("ABCD-1234");

    fireEvent.click(
      screen.getByRole("button", { name: "Use Authenticator App Instead" }),
    );
    expect(screen.getByText("Verification Code")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Use Backup Code Instead" }),
    );
    expect(screen.getByLabelText("Backup Code")).toHaveValue("");
  });

  it("still shows a normal credentials error when login fails", async () => {
    loginMock.mockResolvedValue({ error: "Invalid credentials" });

    const { default: Login } = await import("@/pages/Login");

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "wrong-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    expect(await screen.findByText("Invalid credentials")).toBeInTheDocument();
  });

  it("shows example placeholders on the login form", async () => {
    const { default: Login } = await import("@/pages/Login");

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );

    expect(
      screen.getByPlaceholderText("e.g. user@example.com"),
    ).toBeInTheDocument();
  });

  it("renders the shared divider and back action on the email code subflow", async () => {
    const { default: Login } = await import("@/pages/Login");

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Sign in with Email Code" }),
    );

    const sendCodeButton = await screen.findByRole("button", {
      name: "Send Code",
    });
    const emailCodeForm = sendCodeButton.closest("form");

    expect(emailCodeForm).not.toBeNull();
    expect(within(emailCodeForm!).getByText("or")).toBeInTheDocument();
    expect(
      within(emailCodeForm!).getByRole("button", {
        name: "Back to password login",
      }),
    ).toBeInTheDocument();
  });
});
