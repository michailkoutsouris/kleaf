import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Loader2,
  Mail,
} from "@/components/ui/phosphor-icons";

import BrandLogo from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import {
  getPasswordRequirements,
  allPasswordRequirementsMet,
  getPasswordsMatchRequirement,
  PasswordStrengthChecklist,
} from "@/components/PasswordStrengthChecklist";
import { useAuth } from "@/context/AuthContext";
import { t, getLanguage, setLanguage, type Language } from "@/lib/i18n";
import { authClient, emailOtp } from "@/lib/auth-client";
import { useAuthPagePresentation } from "@/hooks/useAuthPagePresentation";
import {
  toUserFacingRequestError,
  withRequestTimeout,
} from "@/lib/request-timeout";
import { CAPTCHA_ENABLED, executeTurnstileInvisible } from "@/lib/turnstile";

const RESET_FLOW_TTL_MS = 5 * 60 * 1000; // 5 minutes

type LoginMode =
  | "password"
  | "emailOtp"
  | "emailOtpVerify"
  | "resetEmail"
  | "resetOtpVerify"
  | "resetNewPassword"
  | "resetSuccess";

const Login = () => {
  useAuthPagePresentation();
  const navigate = useNavigate();
  const [credential, setCredential] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [infoMessage, setInfoMessage] = useState("");
  const [activeLanguage, setActiveLanguage] = useState<Language>(() =>
    getLanguage(),
  );

  const [requireMFA, setRequireMFA] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaLoading, setMfaLoading] = useState(false);
  const [mfaError, setMfaError] = useState("");
  const [mfaMethod, setMfaMethod] = useState<"totp" | "backup_code">("totp");

  // Login mode state
  const [loginMode, setLoginMode] = useState<LoginMode>("password");

  // Email OTP sign-in state
  const [otpEmail, setOtpEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState("");
  const [otpResendCooldown, setOtpResendCooldown] = useState(0);

  // Password reset state
  const [resetEmail, setResetEmail] = useState("");
  const [resetOtpCode, setResetOtpCode] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetResendCooldown, setResetResendCooldown] = useState(0);

  // Reset flow TTL — leaving the flow invalidates it
  const resetFlowActiveRef = useRef(false);
  const resetStartTimeRef = useRef<number>(0);

  const { login, isAuthenticated, completeAuthBootstrap } = useAuth();

  // Passkey state
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [passkeyAvailable, setPasskeyAvailable] = useState(false);

  // Social sign-in state
  const [socialLoading, setSocialLoading] = useState<string | null>(null);

  // TTL refs
  const mfaStartRef = useRef<number>(0);

  // Redirect if already authenticated
  useEffect(() => {
    if (isAuthenticated) {
      navigate("/dashboard", { replace: true });
    }
  }, [isAuthenticated, navigate]);

  // Check if WebAuthn/passkeys are available on this device
  useEffect(() => {
    if (
      window.PublicKeyCredential &&
      typeof window.PublicKeyCredential
        .isUserVerifyingPlatformAuthenticatorAvailable === "function"
    ) {
      window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(
        (available) => setPasskeyAvailable(available),
      );
    }
  }, []);

  useEffect(() => {
    // Respect saved language preference; default to Greek if none saved
    const savedLang = localStorage.getItem("language") as Language | null;
    const lang = savedLang || "el";
    setLanguage(lang);
    setActiveLanguage(lang);
    if (!savedLang) {
      localStorage.setItem("language", "el");
    }
  }, []);

  // OTP resend cooldown timer
  useEffect(() => {
    if (otpResendCooldown <= 0) return;
    const timer = setTimeout(() => setOtpResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [otpResendCooldown]);

  // Reset resend cooldown timer
  useEffect(() => {
    if (resetResendCooldown <= 0) return;
    const timer = setTimeout(() => setResetResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resetResendCooldown]);

  // ─── Social callback error detection ───────────────────────
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const socialError = params.get("error");
    const socialErrorDesc = params.get("error_description");

    if (!socialError) return;

    // Clean URL params
    const cleanUrl = window.location.pathname;
    window.history.replaceState({}, "", cleanUrl);

    // Handle "not onboarded" redirect from ProtectedRoute
    if (socialError === "not_onboarded") {
      setError(
        t(
          "This social account is not linked to an active LM Korvin account. Please sign up first or log in with your credentials.",
        ),
      );
      return;
    }

    // Suppress user-cancelled flows
    const normalized = socialError.toLowerCase();
    const descNormalized = (socialErrorDesc || "").toLowerCase();
    const CANCEL_HINTS = [
      "access_denied",
      "cancel",
      "cancelled",
      "canceled",
      "aborted",
      "popup_closed",
    ];
    if (
      CANCEL_HINTS.some(
        (h) => normalized.includes(h) || descNormalized.includes(h),
      )
    )
      return;

    // Check for "not onboarded" social login attempt
    if (
      normalized.includes("not_onboarded") ||
      descNormalized.includes("not_onboarded")
    ) {
      setError(
        t(
          "This social account is not linked to an active LM Korvin account. Please sign up first or log in with your credentials.",
        ),
      );
      return;
    }

    let description = t("Social sign-in failed. Please try again.");
    if (
      normalized.includes("account_already_linked") ||
      normalized.includes("already linked")
    ) {
      description = t("This social account is already linked to another user.");
    } else if (socialErrorDesc) {
      try {
        description = decodeURIComponent(socialErrorDesc.replace(/\+/g, " "));
      } catch {
        /* ignore */
      }
    }
    setError(description);
  }, []); // mount-only

  // ─── Password reset flow TTL enforcement ───────────────────
  useEffect(() => {
    const isResetMode =
      loginMode === "resetOtpVerify" || loginMode === "resetNewPassword";

    if (isResetMode) {
      if (!resetFlowActiveRef.current) {
        resetFlowActiveRef.current = true;
        resetStartTimeRef.current = Date.now();
      }
    }

    if (
      !isResetMode &&
      loginMode !== "resetEmail" &&
      loginMode !== "resetSuccess"
    ) {
      // User left the reset flow — invalidate it
      if (resetFlowActiveRef.current) {
        resetFlowActiveRef.current = false;
        resetStartTimeRef.current = 0;
        setResetOtpCode("");
        setResetNewPassword("");
        setResetConfirmPassword("");
        setResetError("");
      }
    }

    if (!isResetMode) return;

    const checkExpiry = () => {
      if (
        resetStartTimeRef.current &&
        Date.now() - resetStartTimeRef.current >= RESET_FLOW_TTL_MS
      ) {
        resetFlowActiveRef.current = false;
        resetStartTimeRef.current = 0;
        setLoginMode("password");
        setResetEmail("");
        setResetOtpCode("");
        setResetNewPassword("");
        setResetConfirmPassword("");
        setResetError("");
        setError(t("Password reset expired. Please start again."));
      }
    };

    checkExpiry();
    const intervalId = window.setInterval(checkExpiry, 10_000);
    return () => window.clearInterval(intervalId);
  }, [loginMode]);

  // ─── MFA 5-minute TTL ─────────────────────────────────────
  useEffect(() => {
    if (requireMFA) {
      if (!mfaStartRef.current) mfaStartRef.current = Date.now();
    } else {
      mfaStartRef.current = 0;
    }
  }, [requireMFA]);

  useEffect(() => {
    if (!requireMFA || !mfaStartRef.current) return;

    const MFA_TTL_MS = 5 * 60 * 1000;
    const checkExpiry = () => {
      if (
        mfaStartRef.current &&
        Date.now() - mfaStartRef.current >= MFA_TTL_MS
      ) {
        setRequireMFA(false);
        setMfaCode("");
        setMfaError("");
        setPassword("");
        setError(t("This step expired. Please start again."));
        mfaStartRef.current = 0;
      }
    };

    const intervalId = window.setInterval(checkExpiry, 10_000);
    return () => window.clearInterval(intervalId);
  }, [requireMFA]);

  const handleLanguageChange = (lang: Language) => {
    setLanguage(lang);
    setActiveLanguage(lang);
  };

  const handlePasskeySignIn = async () => {
    setError("");
    setPasskeyLoading(true);
    try {
      const result = await withRequestTimeout(authClient.signIn.passkey(), {
        message: t("Passkey sign-in is taking too long. Please try again."),
      });

      if (result?.error) {
        throw new Error(result.error.message || "Passkey sign-in failed");
      }

      await withRequestTimeout(completeAuthBootstrap(), {
        message: t(
          "Loading your account is taking too long. Please try again.",
        ),
      });

      // Navigation is handled by the isAuthenticated useEffect
    } catch (err) {
      // User cancellation is not an error worth showing
      if (
        err instanceof Error &&
        (err.name === "NotAllowedError" ||
          err.message.includes("cancelled") ||
          err.message.includes("canceled") ||
          err.message.includes(
            "The operation either timed out or was not allowed",
          ))
      ) {
        // Silently ignore user cancellation
        return;
      }
      const message = toUserFacingRequestError(err, "Passkey sign-in failed");
      setError(t(message) || t("Passkey sign-in failed"));
    } finally {
      setPasskeyLoading(false);
    }
  };

  const handleSocialSignIn = async (
    provider: "google" | "microsoft" | "facebook",
  ) => {
    setSocialLoading(provider);
    setError("");
    try {
      await authClient.signIn.social({
        provider,
        callbackURL: "/dashboard",
        errorCallbackURL: "/login",
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setError(t(message) || t("Social sign-in failed. Please try again."));
      setSocialLoading(null);
    }
  };

  const handleMFAVerify = async (e?: FormEvent, codeOverride?: string) => {
    e?.preventDefault();
    const code = codeOverride ?? mfaCode;
    setMfaError("");

    if (!code || (mfaMethod === "totp" && code.length !== 6)) {
      setMfaError(t("Please enter a valid 6-digit code"));
      return;
    }

    if (mfaMethod === "backup_code" && code.replace(/-/g, "").length < 8) {
      setMfaError(t("Please enter a valid backup code"));
      return;
    }

    setMfaLoading(true);

    try {
      let result;

      if (mfaMethod === "totp") {
        result = await authClient.twoFactor.verifyTotp({
          code,
        });
      } else {
        result = await authClient.twoFactor.verifyBackupCode({
          code: code.replace(/-/g, ""),
        });
      }

      if (result.error) {
        throw new Error(result.error.message || "Verification failed");
      }

      await completeAuthBootstrap();

      // Navigation is handled by the isAuthenticated useEffect
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setMfaError(t(message) || t("Invalid verification code"));
    } finally {
      setMfaLoading(false);
    }
  };

  const handleBackToLogin = () => {
    setRequireMFA(false);
    setMfaMethod("totp");
    setMfaCode("");
    setMfaError("");
    setPassword("");
    mfaStartRef.current = 0;
  };

  // ─── Email OTP sign-in handlers ───────────────────────────
  const handleOtpSendCode = async (e?: FormEvent) => {
    e?.preventDefault();
    setOtpError("");

    if (!otpEmail || !otpEmail.includes("@")) {
      setOtpError(t("Enter your email"));
      return;
    }

    setOtpLoading(true);

    try {
      let captchaToken: string | undefined;
      if (CAPTCHA_ENABLED) {
        try {
          captchaToken = await executeTurnstileInvisible();
        } catch {
          setOtpError(t("Please complete the security check"));
          setOtpLoading(false);
          return;
        }
      }

      const result = await withRequestTimeout(
        emailOtp.sendVerificationOtp({
          email: otpEmail,
          type: "sign-in",
          fetchOptions: captchaToken
            ? { headers: { "x-captcha-response": captchaToken } }
            : undefined,
        }),
        {
          message: t(
            "Sending the verification code is taking too long. Please try again.",
          ),
        },
      );

      if (result.error) {
        throw new Error(result.error.message || "Failed to send code");
      }

      setLoginMode("emailOtpVerify");
      setOtpResendCooldown(60);
      setInfoMessage(
        t(
          "If an account exists for this email, a code has been sent. Please check your inbox.",
        ),
      );
    } catch (err) {
      const message = toUserFacingRequestError(err, "Failed to send code");
      setOtpError(t(message) || t("Failed to send code"));
    } finally {
      setOtpLoading(false);
    }
  };

  /**
   * OTP sign-in: use authClient.signIn.emailOtp() which hits POST /sign-in/email-otp.
   * This is the correct Better Auth endpoint — NOT emailOtp.verifyOtp (which doesn't exist).
   */
  const handleOtpVerify = async (e?: FormEvent, codeOverride?: string) => {
    e?.preventDefault();
    const code = codeOverride ?? otpCode;
    setOtpError("");
    setInfoMessage("");

    if (!code || code.length !== 6) {
      setOtpError(t("Please enter a valid 6-digit code"));
      return;
    }

    setOtpLoading(true);

    try {
      const result = await withRequestTimeout(
        authClient.signIn.emailOtp({
          email: otpEmail,
          otp: code,
        }),
        {
          message: t(
            "Signing in with the verification code is taking too long. Please try again.",
          ),
        },
      );

      if (result.error) {
        throw new Error(result.error.message || "Invalid or expired code");
      }

      await withRequestTimeout(completeAuthBootstrap(), {
        message: t(
          "Loading your account is taking too long. Please try again.",
        ),
      });

      // Navigation is handled by the isAuthenticated useEffect
    } catch (err) {
      const message = toUserFacingRequestError(err);
      setOtpError(t(message) || t("Invalid or expired code"));
      // Clear the input so the user can immediately re-type a new code
      setOtpCode("");
    } finally {
      setOtpLoading(false);
    }
  };

  const handleOtpResend = async () => {
    if (otpResendCooldown > 0) return;
    setOtpError("");

    try {
      const result = await withRequestTimeout(
        emailOtp.sendVerificationOtp({
          email: otpEmail,
          type: "sign-in",
        }),
        {
          message: t(
            "Resending the verification code is taking too long. Please try again.",
          ),
        },
      );

      if (result.error) {
        throw new Error(result.error.message || "Failed to resend code");
      }

      setOtpResendCooldown(60);
      setInfoMessage(
        t(
          "If an account exists for this email, a code has been sent. Please check your inbox.",
        ),
      );
    } catch (err) {
      const message = toUserFacingRequestError(err, "Failed to resend code");
      setOtpError(t(message) || message);
    }
  };

  // ─── Password Reset via OTP handlers ──────────────────────
  const handleResetSendCode = async (e?: FormEvent) => {
    e?.preventDefault();
    setResetError("");

    if (!resetEmail || !resetEmail.includes("@")) {
      setResetError(t("Enter your email"));
      return;
    }

    setResetLoading(true);

    try {
      // Server-side rate limit check: 3 attempts per 15 minutes
      const limitRes = await withRequestTimeout(
        fetch("/api/signup/check-reset-limit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ email: resetEmail }),
        }),
        {
          message: t(
            "Checking password reset availability is taking too long. Please try again.",
          ),
        },
      );

      if (limitRes.status === 429) {
        const limitData = await limitRes.json().catch(() => ({}));
        const minutes = Math.ceil((limitData.retryAfterMs || 900000) / 60000);
        throw new Error(
          t(
            "Too many reset attempts. Please try again in {min} minutes.",
          ).replace("{min}", String(minutes)),
        );
      }

      const result = await withRequestTimeout(
        emailOtp.sendVerificationOtp({
          email: resetEmail,
          type: "forget-password",
        }),
        {
          message: t(
            "Sending the reset code is taking too long. Please try again.",
          ),
        },
      );

      if (result.error) {
        throw new Error(result.error.message || "Failed to send reset code");
      }

      setLoginMode("resetOtpVerify");
      setResetResendCooldown(60);
      setInfoMessage(
        t("If an account exists for this email, a reset code has been sent."),
      );
    } catch (err) {
      const message = toUserFacingRequestError(
        err,
        "Failed to send reset code",
      );
      setResetError(t(message) || t("Failed to send reset code"));
    } finally {
      setResetLoading(false);
    }
  };

  const handleResetOtpVerify = async (e?: FormEvent, codeOverride?: string) => {
    e?.preventDefault();
    const code = codeOverride ?? resetOtpCode;
    setResetError("");
    setInfoMessage("");

    if (!code || code.length !== 6) {
      setResetError(t("Please enter a valid 6-digit code"));
      return;
    }

    // Validate OTP before proceeding to password step
    setResetLoading(true);

    try {
      const result = await withRequestTimeout(
        emailOtp.checkVerificationOtp({
          email: resetEmail,
          otp: code,
          type: "forget-password",
        }),
        {
          message: t(
            "Verifying the reset code is taking too long. Please try again.",
          ),
        },
      );

      if (result.error) {
        throw new Error(result.error.message || "Invalid or expired code");
      }

      setLoginMode("resetNewPassword");
    } catch (err) {
      const message = toUserFacingRequestError(err);
      setResetError(t(message) || t("Invalid or expired code"));
    } finally {
      setResetLoading(false);
    }
  };

  const handleResetResendCode = async () => {
    if (resetResendCooldown > 0) return;
    setResetError("");

    try {
      const result = await withRequestTimeout(
        emailOtp.sendVerificationOtp({
          email: resetEmail,
          type: "forget-password",
        }),
        {
          message: t(
            "Resending the reset code is taking too long. Please try again.",
          ),
        },
      );

      if (result.error) {
        throw new Error(result.error.message || "Failed to send reset code");
      }

      setResetResendCooldown(60);
      setInfoMessage(
        t("If an account exists for this email, a reset code has been sent."),
      );
    } catch (err) {
      const message = toUserFacingRequestError(
        err,
        "Failed to send reset code",
      );
      setResetError(t(message) || message);
    }
  };

  const resetPasswordRequirements = getPasswordRequirements(resetNewPassword);
  const resetAllRequirementsMet = allPasswordRequirementsMet(
    resetPasswordRequirements,
  );

  const handleResetSubmitNewPassword = async (e?: FormEvent) => {
    e?.preventDefault();
    setResetError("");

    if (!resetAllRequirementsMet) {
      setResetError(t("Password does not meet requirements"));
      return;
    }

    if (resetNewPassword !== resetConfirmPassword) {
      setResetError(t("New passwords do not match."));
      return;
    }

    setResetLoading(true);

    try {
      const result = await withRequestTimeout(
        emailOtp.resetPassword({
          email: resetEmail,
          otp: resetOtpCode,
          password: resetNewPassword,
        }),
        {
          message: t(
            "Resetting your password is taking too long. Please try again.",
          ),
        },
      );

      if (result.error) {
        throw new Error(result.error.message || "Failed to reset password");
      }

      setLoginMode("resetSuccess");
      resetFlowActiveRef.current = false;
      resetStartTimeRef.current = 0;
    } catch (err) {
      const message = toUserFacingRequestError(err);
      setResetError(t(message) || t("Failed to reset password"));
    } finally {
      setResetLoading(false);
    }
  };

  const handleBackToPasswordLogin = () => {
    setLoginMode("password");
    setOtpEmail("");
    setOtpCode("");
    setOtpError("");
    setResetEmail("");
    setResetOtpCode("");
    setResetNewPassword("");
    setResetConfirmPassword("");
    setResetError("");
    setError("");
    resetFlowActiveRef.current = false;
    resetStartTimeRef.current = 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    if (!credential) {
      setError(t("Email is required"));
      return;
    }

    if (!credential.includes("@")) {
      setError(t("Valid email is required"));
      return;
    }

    if (!password) {
      setError(t("Password is required"));
      return;
    }

    setLoading(true);

    try {
      let captchaToken: string | undefined;
      if (CAPTCHA_ENABLED) {
        try {
          captchaToken = await executeTurnstileInvisible();
        } catch {
          setError(t("Please complete the security check"));
          setLoading(false);
          return;
        }
      }

      const result = await login(
        credential,
        password,
        captchaToken,
      );

      if (result.error) {
        setError(t(result.error) || t("Login failed. Please try again."));
        return;
      }

      if (result.requireMFA) {
        setRequireMFA(true);
        setMfaMethod("totp");
        setMfaCode("");
        setMfaError("");
        setError("");
        return;
      }

      // Successful login is finalized by the Better Auth session + profile
      // reactivity. The isAuthenticated effect above performs the redirect
      // once both are present, which avoids a route race in Docker/proxy
      // deployments.
    } catch (err) {
      const message = err instanceof Error ? err.message : "Login failed";
      setError(t(message) || t("Login failed. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  // ─── Determine card header text ───────────────────────────
  const getHeaderTitle = () => {
    if (requireMFA) return t("Two-Factor Authentication");
    if (loginMode === "emailOtp") return t("Sign in with Email Code");
    if (loginMode === "emailOtpVerify") return t("Enter verification code");
    if (loginMode === "resetEmail") return t("Reset Password");
    if (loginMode === "resetOtpVerify") return t("Enter verification code");
    if (loginMode === "resetNewPassword") return t("Reset Password");
    if (loginMode === "resetSuccess") return t("Reset Password");
    return t("Welcome back!");
  };

  const getHeaderDescription = () => {
    if (requireMFA) {
      return mfaMethod === "backup_code"
        ? t("Enter one of your backup codes")
        : t("Enter your verification code");
    }
    if (loginMode === "emailOtp") return t("Enter your email");
    if (loginMode === "emailOtpVerify")
      return t("Enter the 6-digit code sent to your email");
    if (loginMode === "resetEmail")
      return t("Enter your email to receive a reset code");
    if (loginMode === "resetOtpVerify")
      return t("Enter the 6-digit code to reset your password");
    if (loginMode === "resetNewPassword") return t("Set your new password");
    if (loginMode === "resetSuccess")
      return t("You can now log in with your new password.");
    return t("Enter your username or email");
  };

  const renderFlowDivider = () => (
    <div className="flex items-center gap-0">
      <span className="h-px flex-1 border-t border-border/70" />
      <span className="px-2 text-xs uppercase text-muted-foreground">
        {t("or")}
      </span>
      <span className="h-px flex-1 border-t border-border/70" />
    </div>
  );

  const renderBackAction = (label: string, onClick: () => void) => (
    <>
      {renderFlowDivider()}
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={onClick}
      >
        <ArrowLeft className="mr-2 h-4 w-4" />
        {label}
      </Button>
    </>
  );

  // ─── Render email OTP send form ───────────────────────────
  const renderEmailOtpSend = () => (
    <form onSubmit={handleOtpSendCode} className="space-y-5">
      {otpError && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <p className="text-sm">{otpError}</p>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="otp-email">{t("Email")}</Label>
        <Input
          id="otp-email"
          type="email"
          placeholder={t("e.g. user@example.com")}
          value={otpEmail}
          onChange={(e) => setOtpEmail(e.target.value)}
          disabled={otpLoading}
          autoComplete="email"
          autoFocus
          required
        />
      </div>

      <Button type="submit" className="w-full" disabled={otpLoading}>
        {otpLoading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {t("Sending...")}
          </>
        ) : (
          <>
            <Mail className="mr-2 h-4 w-4" />
            {t("Send Code")}
          </>
        )}
      </Button>

      {renderBackAction(
        t("Back to password login"),
        handleBackToPasswordLogin,
      )}
    </form>
  );

  // ─── Render email OTP verify form ─────────────────────────
  const renderEmailOtpVerify = () => (
    <form onSubmit={handleOtpVerify} className="space-y-5">
      {otpError && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <p className="text-sm">{otpError}</p>
        </div>
      )}

      {!otpError && infoMessage && (
        <div className="flex items-center gap-2 rounded-md border border-blue-500/30 bg-blue-500/10 p-3 text-blue-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <p className="text-sm">{infoMessage}</p>
        </div>
      )}

      <div className="flex flex-col items-center space-y-4">
        <p className="text-center text-sm text-muted-foreground">
          {t("We sent a 6-digit code to")}{" "}
          <span className="font-medium text-foreground">{otpEmail}</span>
        </p>

        <InputOTP
          maxLength={6}
          pattern={REGEXP_ONLY_DIGITS}
          value={otpCode}
          onChange={(value) => {
            setOtpCode(value);
            setOtpError("");
          }}
          onComplete={(value) => handleOtpVerify(undefined, value)}
          disabled={otpLoading}
          autoFocus
        >
          <InputOTPGroup>
            <InputOTPSlot index={0} />
            <InputOTPSlot index={1} />
            <InputOTPSlot index={2} />
            <InputOTPSlot index={3} />
            <InputOTPSlot index={4} />
            <InputOTPSlot index={5} />
          </InputOTPGroup>
        </InputOTP>

        <p className="text-xs text-muted-foreground">
          {t("Didn't receive the code?")}{" "}
          {otpResendCooldown > 0 ? (
            <span className="text-muted-foreground">
              {t("Resend in")} {otpResendCooldown}s
            </span>
          ) : (
            <button
              type="button"
              onClick={handleOtpResend}
              className="text-primary underline underline-offset-2 hover:text-primary/80 focus-visible:outline-none"
            >
              {t("Resend Code")}
            </button>
          )}
        </p>
      </div>

      <Button
        type="submit"
        className="w-full"
        disabled={otpLoading || otpCode.length !== 6}
      >
        {otpLoading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {t("Verifying code...")}
          </>
        ) : (
          t("Verify and Login")
        )}
      </Button>

      {renderBackAction(t("Back"), () => {
        setLoginMode("emailOtp");
        setOtpCode("");
        setOtpError("");
      })}
    </form>
  );

  // ─── Render password reset: email entry ───────────────────
  const renderResetEmailForm = () => (
    <form onSubmit={handleResetSendCode} className="space-y-5">
      {resetError && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <p className="text-sm">{resetError}</p>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="reset-email">{t("Email")}</Label>
        <Input
          id="reset-email"
          type="email"
          placeholder={t("e.g. user@example.com")}
          value={resetEmail}
          onChange={(e) => setResetEmail(e.target.value)}
          disabled={resetLoading}
          autoComplete="email"
          autoFocus
          required
        />
      </div>

      <Button type="submit" className="w-full" disabled={resetLoading}>
        {resetLoading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {t("Sending...")}
          </>
        ) : (
          <>
            <Mail className="mr-2 h-4 w-4" />
            {t("Send Reset Code")}
          </>
        )}
      </Button>

      {renderBackAction(
        t("Back to password login"),
        handleBackToPasswordLogin,
      )}
    </form>
  );

  // ─── Render password reset: OTP verify ────────────────────
  const renderResetOtpVerify = () => (
    <form onSubmit={handleResetOtpVerify} className="space-y-5">
      {resetError && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <p className="text-sm">{resetError}</p>
        </div>
      )}

      {!resetError && infoMessage && (
        <div className="flex items-center gap-2 rounded-md border border-blue-500/30 bg-blue-500/10 p-3 text-blue-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <p className="text-sm">{infoMessage}</p>
        </div>
      )}

      <div className="flex flex-col items-center space-y-4">
        <p className="text-center text-sm text-muted-foreground">
          {t("We sent a 6-digit code to")}{" "}
          <span className="font-medium text-foreground">{resetEmail}</span>
        </p>

        <InputOTP
          maxLength={6}
          pattern={REGEXP_ONLY_DIGITS}
          value={resetOtpCode}
          onChange={(value) => {
            setResetOtpCode(value);
            setResetError("");
          }}
          onComplete={(value) => handleResetOtpVerify(undefined, value)}
          disabled={resetLoading}
          autoFocus
        >
          <InputOTPGroup>
            <InputOTPSlot index={0} />
            <InputOTPSlot index={1} />
            <InputOTPSlot index={2} />
            <InputOTPSlot index={3} />
            <InputOTPSlot index={4} />
            <InputOTPSlot index={5} />
          </InputOTPGroup>
        </InputOTP>

        <p className="text-xs text-muted-foreground">
          {t("Didn't receive the code?")}{" "}
          {resetResendCooldown > 0 ? (
            <span className="text-muted-foreground">
              {t("Resend in")} {resetResendCooldown}s
            </span>
          ) : (
            <button
              type="button"
              onClick={handleResetResendCode}
              className="text-primary underline underline-offset-2 hover:text-primary/80 focus-visible:outline-none"
            >
              {t("Resend Code")}
            </button>
          )}
        </p>
      </div>

      <Button
        type="submit"
        className="w-full"
        disabled={resetLoading || resetOtpCode.length !== 6}
      >
        {resetLoading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {t("Verifying code...")}
          </>
        ) : (
          t("Verify Code")
        )}
      </Button>

      {renderBackAction(t("Back"), () => {
        setLoginMode("resetEmail");
        setResetOtpCode("");
        setResetError("");
        resetFlowActiveRef.current = false;
        resetStartTimeRef.current = 0;
      })}
    </form>
  );

  // ─── Render password reset: new password entry ────────────
  const renderResetNewPasswordForm = () => (
    <form onSubmit={handleResetSubmitNewPassword} className="space-y-5">
      {resetError && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <p className="text-sm">{resetError}</p>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="reset-new-password">{t("New Password")}</Label>
        <PasswordInput
          id="reset-new-password"
          placeholder={t("Enter new password")}
          value={resetNewPassword}
          onChange={(e) => setResetNewPassword(e.target.value)}
          disabled={resetLoading}
          autoFocus
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="reset-confirm-password">
          {t("Confirm New Password")}
        </Label>
        <PasswordInput
          id="reset-confirm-password"
          placeholder={t("Confirm new password")}
          value={resetConfirmPassword}
          onChange={(e) => setResetConfirmPassword(e.target.value)}
          disabled={resetLoading}
        />
      </div>

      <PasswordStrengthChecklist
        requirements={resetPasswordRequirements}
        passwordsMatch={getPasswordsMatchRequirement(
          resetNewPassword,
          resetConfirmPassword,
        )}
      />

      <Button
        type="submit"
        className="w-full"
        disabled={
          resetLoading ||
          !resetAllRequirementsMet ||
          resetNewPassword !== resetConfirmPassword
        }
      >
        {resetLoading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {t("Resetting password...")}
          </>
        ) : (
          <>
            <KeyRound className="mr-2 h-4 w-4" />
            {t("Reset Password")}
          </>
        )}
      </Button>

      {renderBackAction(t("Back"), () => {
        // Going back from new password step restarts the flow
        setLoginMode("resetEmail");
        setResetOtpCode("");
        setResetNewPassword("");
        setResetConfirmPassword("");
        setResetError("");
        resetFlowActiveRef.current = false;
        resetStartTimeRef.current = 0;
      })}
    </form>
  );

  // ─── Render password reset: success ───────────────────────
  const renderResetSuccess = () => (
    <div className="space-y-5">
      <div className="flex flex-col items-center space-y-3 py-4">
        <CheckCircle2 className="h-12 w-12 text-primary" />
        <p className="text-center text-sm text-muted-foreground">
          {t("Password reset successful!")}
        </p>
      </div>

      <Button
        type="button"
        className="w-full"
        onClick={handleBackToPasswordLogin}
      >
        {t("Back to login")}
      </Button>
    </div>
  );

  // ─── Render mode content ──────────────────────────────────
  const renderModeContent = () => {
    if (loginMode === "emailOtp") return renderEmailOtpSend();
    if (loginMode === "emailOtpVerify") return renderEmailOtpVerify();
    if (loginMode === "resetEmail") return renderResetEmailForm();
    if (loginMode === "resetOtpVerify") return renderResetOtpVerify();
    if (loginMode === "resetNewPassword") return renderResetNewPasswordForm();
    if (loginMode === "resetSuccess") return renderResetSuccess();
    return null;
  };

  return (
    <div className="korvin-login-bg flex min-h-screen flex-col">
      {/* ── Top header ─────────────────────────────────────────────── */}
      <header className="relative z-10 mx-auto flex w-full max-w-[1280px] items-center justify-between gap-3 px-5 py-4 lg:px-8">
        <Link to="/" className="transition-opacity hover:opacity-80">
          <BrandLogo />
        </Link>

        <div className="ml-auto flex shrink-0 flex-nowrap items-center justify-end gap-2.5">
          {/* Language toggle */}
          <div className="flex items-center gap-0.5 rounded-lg border border-border/70 bg-card/80 p-0.5 shadow-sm shadow-black/5 backdrop-blur">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                "h-10 px-3 text-xs font-medium lg:h-7 lg:px-2.5",
                activeLanguage === "el"
                  ? "bg-foreground/10 text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => handleLanguageChange("el")}
              aria-pressed={activeLanguage === "el"}
            >
              EL
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                "h-10 px-3 text-xs font-medium lg:h-7 lg:px-2.5",
                activeLanguage === "en"
                  ? "bg-foreground/10 text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => handleLanguageChange("en")}
              aria-pressed={activeLanguage === "en"}
            >
              EN
            </Button>
          </div>

          {/* Home link */}
          <a
            href="https://lmkorvin.com"
            className="flex min-h-10 items-center gap-1.5 rounded-md px-3 py-2 text-[0.78rem] font-medium text-muted-foreground transition-colors hover:bg-card/80 hover:text-foreground lg:min-h-0 lg:px-2.5 lg:py-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">lmkorvin.com</span>
          </a>
        </div>
      </header>

      {/* ── Centered auth card ─────────────────────────────────────── */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-5 py-8">
        <div className="w-full max-w-[420px]">
          <Card className="border-border/70 bg-card/80 shadow-2xl shadow-black/10 backdrop-blur-xl dark:shadow-black/40">
            <CardHeader className="space-y-1.5 pb-4">
              <CardTitle className="text-xl font-semibold text-foreground">
                {getHeaderTitle()}
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                {getHeaderDescription()}
              </CardDescription>
            </CardHeader>

            <CardContent>
              {requireMFA ? (
                <form onSubmit={handleMFAVerify} className="space-y-5">
                  {mfaError ? (
                    <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <p className="text-sm">{mfaError}</p>
                    </div>
                  ) : null}

                  {mfaMethod === "totp" ? (
                    <div className="flex flex-col items-center space-y-2">
                      <Label>{t("Verification Code")}</Label>
                      <InputOTP
                        maxLength={6}
                        pattern={REGEXP_ONLY_DIGITS}
                        value={mfaCode}
                        onChange={(value) => {
                          setMfaCode(value);
                          setMfaError("");
                        }}
                        onComplete={(value) =>
                          handleMFAVerify(undefined, value)
                        }
                        disabled={mfaLoading}
                        autoFocus
                      >
                        <InputOTPGroup>
                          <InputOTPSlot index={0} />
                          <InputOTPSlot index={1} />
                          <InputOTPSlot index={2} />
                          <InputOTPSlot index={3} />
                          <InputOTPSlot index={4} />
                          <InputOTPSlot index={5} />
                        </InputOTPGroup>
                      </InputOTP>
                      <p className="text-sm text-muted-foreground">
                        {t(
                          "Enter the 6-digit code from your authenticator app",
                        )}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label htmlFor="backup-code">{t("Backup Code")}</Label>
                      <Input
                        id="backup-code"
                        type="text"
                        value={mfaCode}
                        onChange={(e) => {
                          const cleaned = e.target.value
                            .toUpperCase()
                            .replace(/[^A-Z0-9]/g, "")
                            .slice(0, 8);
                          setMfaCode(
                            cleaned.length <= 4
                              ? cleaned
                              : `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`,
                          );
                        }}
                        className="text-center font-mono text-lg uppercase"
                        maxLength={9}
                        disabled={mfaLoading}
                        autoFocus
                      />
                      <p className="text-sm text-muted-foreground">
                        {t("Enter one of your backup codes")}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    <Button
                      type="submit"
                      className="w-full"
                      disabled={mfaLoading || !mfaCode}
                    >
                      {mfaLoading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          {t("Verifying...")}
                        </>
                      ) : (
                        t("Verify and Login")
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={mfaLoading}
                      onClick={() => {
                        setMfaMethod(
                          mfaMethod === "totp" ? "backup_code" : "totp",
                        );
                        setMfaCode("");
                        setMfaError("");
                      }}
                    >
                      {mfaMethod === "totp"
                        ? t("Use Backup Code Instead")
                        : t("Use Authenticator App Instead")}
                    </Button>
                  </div>

                  {renderBackAction(t("Back to Login"), handleBackToLogin)}
                </form>
              ) : loginMode !== "password" ? (
                renderModeContent()
              ) : (
                <form onSubmit={handleSubmit} className="space-y-5">
                  {error ? (
                    <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <p className="text-sm">{error}</p>
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    <Label htmlFor="credential">{t("Email")}</Label>
                    <Input
                      id="credential"
                      type="text"
                      placeholder={t("e.g. user@example.com")}
                      value={credential}
                      onChange={(e) => setCredential(e.target.value)}
                      disabled={loading}
                      autoComplete="email webauthn"
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="password">{t("Password")}</Label>
                    <PasswordInput
                      id="password"
                      placeholder={t("Enter your password")}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={loading}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setLoginMode("resetEmail");
                        setError("");
                      }}
                      className="self-start rounded-md text-left text-xs leading-none text-primary transition-colors hover:text-primary/80 focus-visible:outline-none"
                    >
                      {t("Forgot password?")}
                    </button>
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={loading}
                  >
                    {loading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {t("Logging in...")}
                      </>
                    ) : (
                      t("Login")
                    )}
                  </Button>

                  {/* Alternative sign-in methods */}
                  {renderFlowDivider()}

                  <div className="flex flex-col gap-2">
                    {/* Email OTP sign-in */}
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      onClick={() => {
                        setLoginMode("emailOtp");
                        setError("");
                      }}
                    >
                      <Mail className="mr-2 h-4 w-4" />
                      {t("Sign in with Email Code")}
                    </Button>

                    {passkeyAvailable && (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        disabled={passkeyLoading}
                        onClick={handlePasskeySignIn}
                      >
                        {passkeyLoading ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            {t("Verifying...")}
                          </>
                        ) : (
                          <>
                            <Fingerprint className="mr-2 h-4 w-4" />
                            {t("Sign in with Passkey")}
                          </>
                        )}
                      </Button>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        disabled={!!socialLoading}
                        onClick={() => handleSocialSignIn("google")}
                        aria-label={t("Continue with Google")}
                        title={t("Continue with Google")}
                      >
                        {socialLoading === "google" ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <svg className="h-4 w-4" viewBox="0 0 24 24">
                            <path
                              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                              fill="#4285F4"
                            />
                            <path
                              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                              fill="#34A853"
                            />
                            <path
                              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                              fill="#FBBC05"
                            />
                            <path
                              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                              fill="#EA4335"
                            />
                          </svg>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        disabled={!!socialLoading}
                        onClick={() => handleSocialSignIn("microsoft")}
                        aria-label={t("Continue with Microsoft")}
                        title={t("Continue with Microsoft")}
                      >
                        {socialLoading === "microsoft" ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <svg className="h-4 w-4" viewBox="0 0 21 21">
                            <rect
                              x="1"
                              y="1"
                              width="9"
                              height="9"
                              fill="#F25022"
                            />
                            <rect
                              x="1"
                              y="11"
                              width="9"
                              height="9"
                              fill="#00A4EF"
                            />
                            <rect
                              x="11"
                              y="1"
                              width="9"
                              height="9"
                              fill="#7FBA00"
                            />
                            <rect
                              x="11"
                              y="11"
                              width="9"
                              height="9"
                              fill="#FFB900"
                            />
                          </svg>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        disabled={!!socialLoading}
                        onClick={() => handleSocialSignIn("facebook")}
                        aria-label={t("Continue with Facebook")}
                        title={t("Continue with Facebook")}
                      >
                        {socialLoading === "facebook" ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <svg
                            className="h-4 w-4"
                            viewBox="0 0 24 24"
                            fill="#1877F2"
                          >
                            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                          </svg>
                        )}
                      </Button>
                    </div>
                  </div>
                </form>
              )}
            </CardContent>

            <CardFooter className="justify-center border-t border-border/70 pt-4">
              <p className="text-center text-sm text-muted-foreground">
                {t("Don't have an account?")}{" "}
                <Link
                  to="/signup"
                  className="inline-flex min-h-10 items-center font-medium text-primary hover:text-primary/80 lg:min-h-0"
                >
                  {t("Sign Up")}
                </Link>
              </p>
            </CardFooter>
          </Card>
        </div>
      </main>

      {/* ── Footer ─────────────────────────────────────────────────── */}
      <footer className="relative z-10 py-4 text-center">
        <p className="text-[0.7rem] text-muted-foreground">
          &copy; {new Date().getFullYear()} LM Korvin &mdash;{" "}
          <a
            href="https://lmkorvin.com"
            className="inline-flex min-h-10 items-center underline decoration-border underline-offset-2 transition-colors hover:text-foreground lg:min-h-0"
          >
            lmkorvin.com
          </a>
        </p>
      </footer>
    </div>
  );
};

export default Login;
