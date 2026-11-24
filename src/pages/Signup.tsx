import {
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, ArrowLeft, Loader2 } from "@/components/ui/phosphor-icons";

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
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import {
  getPasswordRequirements,
  allPasswordRequirementsMet,
  getPasswordsMatchRequirement,
  PasswordStrengthChecklist,
} from "@/components/PasswordStrengthChecklist";
import { t, getLanguage, setLanguage, type Language } from "@/lib/i18n";
import { authClient } from "@/lib/auth-client";
import { useAuth } from "@/context/AuthContext";
import { useAuthPagePresentation } from "@/hooks/useAuthPagePresentation";
import {
  toUserFacingRequestError,
  withRequestTimeout,
} from "@/lib/request-timeout";
import { CAPTCHA_ENABLED, executeTurnstileInvisible } from "@/lib/turnstile";

const Signup = () => {
  const navigate = useNavigate();
  const { authResolution, completeAuthBootstrap } = useAuth();

  useAuthPagePresentation();

  // Form state
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [signupCompleted, setSignupCompleted] = useState(false);

  // Language
  const [activeLanguage, setActiveLanguage] = useState<Language>(() =>
    getLanguage(),
  );

  // Password requirements
  const passwordRequirements = getPasswordRequirements(password);
  const allRequirementsMet = allPasswordRequirementsMet(passwordRequirements);
  const passwordsMatch = getPasswordsMatchRequirement(password, confirmPassword);

  useEffect(() => {
    const savedLang = localStorage.getItem("language") as Language | null;
    const lang = savedLang || "el";
    setLanguage(lang);
    setActiveLanguage(lang);
    if (!savedLang) {
      localStorage.setItem("language", "el");
    }
  }, []);

  useEffect(() => {
    if (signupCompleted && authResolution === "authenticated") {
      navigate("/dashboard", { replace: true });
    }
  }, [authResolution, navigate, signupCompleted]);

  useEffect(() => {
    if (!signupCompleted) {
      return;
    }

    if (authResolution === "unauthenticated") {
      setSignupCompleted(false);
      setError(
        t(
          "Your account was created, but we could not finish signing you in. Please log in to continue.",
        ),
      );
    }
  }, [authResolution, signupCompleted]);

  // ─── Language toggle ──────────────────────────────────────
  const handleLanguageChange = (lang: Language) => {
    setLanguage(lang);
    setActiveLanguage(lang);
  };

  // ─── Form submission ──────────────────────────────────────
  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");

    const formData = new FormData(e.currentTarget);
    const submittedFirstName = String(formData.get("firstName") ?? firstName).trim();
    const submittedLastName = String(formData.get("lastName") ?? lastName).trim();
    const submittedEmail = String(formData.get("email") ?? email).trim().toLowerCase();
    const submittedPassword = String(formData.get("password") ?? password);
    const submittedConfirmPassword = String(
      formData.get("confirmPassword") ?? confirmPassword,
    );
    const submittedPasswordRequirements =
      getPasswordRequirements(submittedPassword);
    const submittedPasswordValid = allPasswordRequirementsMet(
      submittedPasswordRequirements,
    );

    // Validate
    if (!submittedFirstName || !submittedLastName) {
      setError(t("First name and last name are required"));
      return;
    }
    if (!submittedEmail.includes("@")) {
      setError(t("Valid email is required"));
      return;
    }
    if (!submittedPasswordValid) {
      setError(t("Password does not meet all requirements"));
      return;
    }
    if (submittedPassword !== submittedConfirmPassword) {
      setError(t("Passwords do not match"));
      return;
    }

    setLoading(true);

    try {
      // Acquire invisible captcha token when enabled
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

      // 1. Call Better Auth native sign-up
      const result = await withRequestTimeout(
        authClient.signUp.email({
          email: submittedEmail,
          password: submittedPassword,
          name: `${submittedFirstName} ${submittedLastName}`,
          // Additional fields configured server-side (Better Auth user
          // additionalFields); spread past the client type's excess-property
          // check without weakening the rest of the call.
          ...({
            firstName: submittedFirstName,
            lastName: submittedLastName,
          } as Record<string, string>),
          fetchOptions: captchaToken
            ? { headers: { "x-captcha-response": captchaToken } }
            : undefined,
        }),
        {
          message: t("Sign-up is taking too long. Please try again."),
        },
      );

      if (result.error) {
        const msg = (result.error.message || "").toLowerCase();
        const code = (result.error.code || "").toLowerCase();
        if (
          msg.includes("already") ||
          msg.includes("exists") ||
          msg.includes("user already")
        ) {
          setError(t("An account with this email already exists."));
        } else if (
          code === "invalid_origin" ||
          code.includes("forbidden") ||
          msg.includes("origin") ||
          msg.includes("forbidden")
        ) {
          setError(t("Signup failed. Please refresh the page and try again."));
        } else if (
          code === "verification_failed" ||
          msg.includes("captcha") ||
          msg.includes("missing_response") ||
          msg.includes("verification failed")
        ) {
          setError(t("Please complete the security check"));
        } else if (msg.includes("password")) {
          setError(t("Password does not meet all requirements"));
        } else {
          setError(
            result.error.message || t("Signup failed. Please try again."),
          );
        }
        setLoading(false);
        return;
      }

      await withRequestTimeout(completeAuthBootstrap(), {
        message: t("Loading your account is taking too long. Please try again."),
      });

      setSignupCompleted(true);
    } catch (err) {
      setSignupCompleted(false);
      setError(
        toUserFacingRequestError(err, t("Signup failed. Please try again.")),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="korvin-login-bg flex min-h-screen flex-col">
      {/* ── Top header ─────────────────────────────────────────────── */}
      <header className="relative z-10 mx-auto flex w-full max-w-[1280px] flex-wrap items-start justify-between gap-3 px-5 py-4 lg:flex-nowrap lg:items-center lg:px-8">
        <Link to="/" className="transition-opacity hover:opacity-80">
          <BrandLogo />
        </Link>

        <div className="flex w-full flex-wrap items-center justify-end gap-2.5 sm:w-auto">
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

      {/* ── Centered signup card ─────────────────────────────────── */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-5 py-8">
        <div className="w-full max-w-[420px]">
          <Card className="border-border/70 bg-card/80 shadow-2xl shadow-black/10 backdrop-blur-xl dark:shadow-black/40">
            <CardHeader className="space-y-1.5 pb-4">
              <CardTitle className="text-xl font-semibold text-foreground">
                {t("Create your account")}
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                {t("Sign up to get started with LM Korvin")}
              </CardDescription>
            </CardHeader>

            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-5">
                {/* Error display */}
                {error ? (
                  <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <p className="text-sm">{error}</p>
                  </div>
                ) : null}

                {/* Name fields — side by side */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="firstName">{t("First Name")}</Label>
                    <Input
                      id="firstName"
                      name="firstName"
                      type="text"
                      placeholder={t("e.g. Alex")}
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      disabled={loading}
                      required
                      autoComplete="given-name"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="lastName">{t("Last Name")}</Label>
                    <Input
                      id="lastName"
                      name="lastName"
                      type="text"
                      placeholder={t("e.g. Papadopoulos")}
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      disabled={loading}
                      required
                      autoComplete="family-name"
                    />
                  </div>
                </div>

                {/* Email */}
                <div className="space-y-2">
                  <Label htmlFor="email">{t("Email")}</Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    placeholder={t("e.g. user@example.com")}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading}
                    required
                    autoComplete="email"
                  />
                </div>

                {/* Password */}
                <div className="space-y-2">
                  <Label htmlFor="password">{t("Password")}</Label>
                  <PasswordInput
                    id="password"
                    name="password"
                    placeholder={t("Create a password")}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={loading}
                    required
                    autoComplete="new-password"
                  />
                </div>

                {/* Confirm Password */}
                <div className="space-y-2">
                  <Label htmlFor="confirmPassword">
                    {t("Confirm Password")}
                  </Label>
                  <PasswordInput
                    id="confirmPassword"
                    name="confirmPassword"
                    placeholder={t("Confirm your password")}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={loading}
                    required
                    autoComplete="new-password"
                  />
                </div>

                {/* Password requirements checklist */}
                {password.length > 0 ? (
                  <PasswordStrengthChecklist
                    requirements={passwordRequirements}
                    passwordsMatch={passwordsMatch}
                  />
                ) : null}

                {/* Submit button */}
                <Button
                  type="submit"
                  className="w-full"
                  disabled={
                    loading ||
                    !allRequirementsMet ||
                    password !== confirmPassword ||
                    !firstName.trim() ||
                    !lastName.trim() ||
                    !email.includes("@")
                  }
                >
                  {loading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {t("Creating account...")}
                    </>
                  ) : (
                    t("Create Account")
                  )}
                </Button>
              </form>
            </CardContent>

            <CardFooter className="justify-center border-t border-border/70 pt-4">
              <p className="text-center text-sm text-muted-foreground">
                {t("Already have an account?")}{" "}
                <Link
                  to="/login"
                  className="inline-flex min-h-10 items-center font-medium text-primary hover:text-primary/80 lg:min-h-0"
                >
                  {t("Log in")}
                </Link>
              </p>
            </CardFooter>
          </Card>
        </div>
      </main>
    </div>
  );
};

export default Signup;
