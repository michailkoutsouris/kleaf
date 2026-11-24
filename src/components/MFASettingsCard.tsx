import { useState, useCallback } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import {
  SettingsEmptyState,
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  Smartphone,
  Key,
  AlertCircle,
  Copy,
  Check,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  X,
  ArrowRight,
  ArrowLeft,
  Loader2,
} from "@/components/ui/phosphor-icons";
import { authClient, useSession, forceSessionRefresh } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import {
  SettingsButtonContent,
} from "@/components/settings/SettingsButtonContent";
import {
  mfaPasswordSchema,
  mfaVerifyCodeSchema,
  validateInput,
} from "@/lib/validation";

const MFASettingsCard = () => {
  const { data: session, isPending } = useSession();
  const { toast } = useToast();

  // Derive 2FA status from session
  const twoFactorEnabled = !!(session?.user as Record<string, unknown>)
    ?.twoFactorEnabled;

  // Setup dialog state
  const [showSetupDialog, setShowSetupDialog] = useState(false);
  const [setupStep, setSetupStep] = useState<
    "password" | "qrcode" | "verify" | "backup"
  >("password");
  const [password, setPassword] = useState("");
  const [totpURI, setTotpURI] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [setupLoading, setSetupLoading] = useState(false);

  // TOTP verification step state
  const [verifyCode, setVerifyCode] = useState("");
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState("");

  // Disable dialog state
  const [showDisableDialog, setShowDisableDialog] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");
  const [disableLoading, setDisableLoading] = useState(false);

  // Backup codes dialog state
  const [showBackupCodesDialog, setShowBackupCodesDialog] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  // Regenerate backup codes dialog state
  const [showRegenerateDialog, setShowRegenerateDialog] = useState(false);
  const [regeneratePassword, setRegeneratePassword] = useState("");
  const [regenerateLoading, setRegenerateLoading] = useState(false);

  // Extract manual key from TOTP URI
  const manualKey = totpURI
    ? new URL(totpURI).searchParams.get("secret") || ""
    : "";

  const handleStartSetup = () => {
    setShowSetupDialog(true);
    setSetupStep("password");
    setPassword("");
    setTotpURI("");
    setBackupCodes([]);
    setVerifyCode("");
    setVerifyError("");
  };

  const handlePasswordSubmit = useCallback(async () => {
    const validation = validateInput(mfaPasswordSchema, { password });
    if (!validation.success) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setSetupLoading(true);
    try {
      const result = await authClient.twoFactor.enable({
        password: validation.data.password,
      });

      if (result.error) {
        throw new Error(result.error.message || t("Setup failed"));
      }

      setTotpURI(result.data?.totpURI || "");
      setBackupCodes(result.data?.backupCodes || []);
      setSetupStep("qrcode");
      setPassword("");
    } catch (error) {
      console.error("Error setting up MFA:", error);
      toast({
        title: t("Couldn't save changes"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to initialize MFA setup"),
        variant: "destructive",
      });
    } finally {
      setSetupLoading(false);
    }
  }, [password, toast]);

  /**
   * Verify TOTP code after the user scans the QR code.
   * This is the step that actually activates 2FA in Better Auth (sets twoFactorEnabled = true).
   */
  const handleVerifySetup = useCallback(
    async (codeOverride?: string) => {
      const code = codeOverride ?? verifyCode;
      const validation = validateInput(mfaVerifyCodeSchema, { code });
      if (!validation.success) {
        setVerifyError(validation.error);
        return;
      }

      setVerifyLoading(true);
      setVerifyError("");
      try {
        const result = await authClient.twoFactor.verifyTotp({
          code: validation.data.code,
        });

        if (result.error) {
          setVerifyError(
            result.error.message || t("Invalid verification code"),
          );
          return;
        }

        // TOTP verified — 2FA is now active. Refresh session to reflect twoFactorEnabled.
        await forceSessionRefresh();
        setSetupStep("backup");
      } catch (error) {
        console.error("TOTP verification error:", error);
        setVerifyError(
          (error instanceof Error && error.message) ||
            t("Failed to verify code"),
        );
      } finally {
        setVerifyLoading(false);
      }
    },
    [verifyCode],
  );

  const handleFinishSetup = () => {
    setShowSetupDialog(false);
    setSetupStep("password");
    setBackupCodes([]);
    setTotpURI("");
    setVerifyCode("");
    setVerifyError("");
    toast({
      title: t("MFA enabled"),
      description: t("Two-factor authentication enabled successfully"),
    });
  };

  const handleDisable = useCallback(async () => {
    const validation = validateInput(mfaPasswordSchema, {
      password: disablePassword,
    });
    if (!validation.success) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setDisableLoading(true);
    try {
      const result = await authClient.twoFactor.disable({
        password: validation.data.password,
      });

      if (result.error) {
        throw new Error(result.error.message || "Failed to disable MFA");
      }

      // Refresh session to reflect twoFactorEnabled = false
      await forceSessionRefresh();

      setShowDisableDialog(false);
      setDisablePassword("");

      toast({
        title: t("MFA disabled"),
        description: t("Two-factor authentication disabled"),
      });
    } catch (error) {
      console.error("Error disabling MFA:", error);
      let errorMsg = t("Failed to disable MFA");
      const errorMessage = error instanceof Error ? error.message : "";
      if (
        errorMessage.includes("Invalid password") ||
        errorMessage.includes("password")
      ) {
        errorMsg = t("Invalid password");
      }

      toast({
        title: t("Couldn't save changes"),
        description: errorMsg,
        variant: "destructive",
      });
    } finally {
      setDisableLoading(false);
    }
  }, [disablePassword, toast]);

  const handleRegenerateBackupCodes = useCallback(async () => {
    const validation = validateInput(mfaPasswordSchema, {
      password: regeneratePassword,
    });
    if (!validation.success) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setRegenerateLoading(true);
    try {
      const result = await authClient.twoFactor.generateBackupCodes({
        password: validation.data.password,
      });

      if (result.error) {
        throw new Error(
          result.error.message || t("Failed to regenerate backup codes"),
        );
      }

      setBackupCodes(result.data?.backupCodes || []);
      setShowRegenerateDialog(false);
      setRegeneratePassword("");
      setShowBackupCodesDialog(true);

      toast({
        title: t("Codes regenerated"),
        description: t("New backup codes generated"),
      });
    } catch (error) {
      console.error("Error regenerating backup codes:", error);
      toast({
        title: t("Couldn't save changes"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to generate backup codes"),
        variant: "destructive",
      });
    } finally {
      setRegenerateLoading(false);
    }
  }, [regeneratePassword, toast]);

  const copyToClipboard = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const copyAllCodes = () => {
    const allCodes = backupCodes.join("\n");
    navigator.clipboard.writeText(allCodes);
    toast({
      title: t("Copied"),
      description: t("All backup codes copied to clipboard"),
    });
  };

  if (isPending) {
    return (
      <SettingsSection
        title={t("Security & Authentication")}
        description={t("Loading...")}
      />
    );
  }

  return (
    <>
      <SettingsSection
        title={t("Two-Factor Authentication")}
        description={t(
          "Protect your account with an authenticator app and backup codes",
        )}
        actions={
          twoFactorEnabled ? (
            <Button
              variant="outline"
              size="settings-action"
              className="text-destructive hover:text-destructive"
              onClick={() => setShowDisableDialog(true)}
              aria-label={t("Disable")}
              title={t("Disable")}
            >
              <SettingsButtonContent
                icon={<ShieldOff className="h-4 w-4" />}
                label={t("Disable")}
              />
            </Button>
          ) : (
            <Button
              size="settings-action"
              onClick={handleStartSetup}
              aria-label={t("Enable")}
              title={t("Enable")}
            >
              <SettingsButtonContent
                icon={<ShieldCheck className="h-4 w-4" />}
                label={t("Enable")}
              />
            </Button>
          )
        }
      >
        {twoFactorEnabled ? (
          <SettingsPanel>
            <SettingsRow
              title={
                <span className="flex items-center gap-2">
                  <Smartphone
                    className="h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  {t("Authenticator App")}
                </span>
              }
              description={t("Configured and active")}
            >
              <Badge variant="success">{t("Enabled")}</Badge>
            </SettingsRow>

            <SettingsRow
              title={
                <span className="flex items-center gap-2">
                  <Key
                    className="h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  {t("Backup Codes")}
                </span>
              }
              description={t("6 one-time recovery codes for emergency access")}
            >
              <Button
                variant="outline"
                size="settings-inline"
                onClick={() => setShowRegenerateDialog(true)}
                aria-label={t("Regenerate")}
                title={t("Regenerate")}
              >
                <SettingsButtonContent
                  icon={<RotateCcw className="h-3.5 w-3.5" />}
                  label={t("Regenerate")}
                  showLabelOnMobile
                />
              </Button>
            </SettingsRow>
          </SettingsPanel>
        ) : (
          <SettingsEmptyState icon={ShieldCheck}>
            {t(
              "Enable 2FA to secure your account with authenticator apps like Google Authenticator or Authy.",
            )}
          </SettingsEmptyState>
        )}
      </SettingsSection>

      {/* Setup Dialog */}
      <Dialog open={showSetupDialog} onOpenChange={setShowSetupDialog}>
        <FormDialogShell
          // xl/lg: the Greek footer labels ("Επαλήθευση & Ενεργοποίηση",
          // "Αντιγραφή όλων των κωδικών") need the wider columns to breathe.
          contentClassName={setupStep === "backup" ? "max-w-xl" : "max-w-lg"}
          title={
            setupStep === "password"
              ? t("Enable Two-Factor Authentication")
              : setupStep === "qrcode"
                ? t("Scan QR Code")
                : setupStep === "verify"
                  ? t("Verify Authenticator")
                  : t("Save Backup Codes")
          }
          description={
            setupStep === "password"
              ? t("Enter your password to continue")
              : setupStep === "qrcode"
                ? t("Scan this QR code with your authenticator app")
                : setupStep === "verify"
                  ? t(
                      "Enter the 6-digit code from your authenticator app to confirm setup",
                    )
                  : t("Save these codes in a secure location")
          }
        >
          {/* Password Step */}
          {setupStep === "password" && (
            <>
              <div className="space-y-4">
                <Field>
                  <FieldLabel htmlFor="setup-password">
                    {t("Password")}
                  </FieldLabel>
                  <Input
                    id="setup-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handlePasswordSubmit()}
                    placeholder={t("Enter your password")}
                  />
                </Field>
              </div>
              <FormDialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowSetupDialog(false)}
                >
                  <X className="h-4 w-4" />
                  {t("Cancel")}
                </Button>
                <Button
                  type="button"
                  onClick={handlePasswordSubmit}
                  disabled={setupLoading}
                >
                  {setupLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  {setupLoading ? t("Loading...") : t("Continue")}
                </Button>
              </FormDialogFooter>
            </>
          )}

          {/* QR Code Step */}
          {setupStep === "qrcode" && (
            <>
              <div className="space-y-4">
                <div className="flex justify-center p-4 bg-white rounded-lg">
                  <QRCodeSVG value={totpURI} size={200} level="M" />
                </div>
                <Field>
                  <FieldLabel>
                    {t("Or enter this key manually:")}
                  </FieldLabel>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      value={manualKey}
                      readOnly
                      className="font-mono text-sm"
                    />
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => copyToClipboard(manualKey, -1)}
                      aria-label={t("Copy to clipboard")}
                    >
                      {copiedIndex === -1 ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </Field>
              </div>
              <FormDialogFooter className="gap-2">
                <Button
                  type="button"
                  onClick={() => setSetupStep("verify")}
                  className="w-full"
                >
                  <ArrowRight className="h-4 w-4" />
                  {t("I've scanned the code")}
                </Button>
              </FormDialogFooter>
            </>
          )}

          {/* Verify TOTP Step */}
          {setupStep === "verify" && (
            <>
              <div className="space-y-4">
                <Field className="items-center">
                  <FieldLabel>
                    {t("Verification Code")}
                  </FieldLabel>
                  <InputOTP
                    maxLength={6}
                    pattern={REGEXP_ONLY_DIGITS}
                    value={verifyCode}
                    onChange={(value) => {
                      setVerifyCode(value);
                      setVerifyError("");
                    }}
                    onComplete={(value) => handleVerifySetup(value)}
                    disabled={verifyLoading}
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
                  {verifyError && (
                    <p className="text-sm text-destructive">{verifyError}</p>
                  )}
                </Field>
              </div>
              <FormDialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSetupStep("qrcode")}
                >
                  <ArrowLeft className="h-4 w-4" />
                  {t("Back")}
                </Button>
                <Button
                  type="button"
                  onClick={() => handleVerifySetup()}
                  disabled={verifyLoading || verifyCode.length !== 6}
                >
                  {verifyLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  {verifyLoading ? t("Verifying...") : t("Verify & Enable")}
                </Button>
              </FormDialogFooter>
            </>
          )}

          {/* Backup Codes Step */}
          {setupStep === "backup" && (
            <>
              <div className="space-y-3">
                <Alert>
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    {t(
                      "Save these codes in a secure location. Each code can only be used once.",
                    )}
                  </AlertDescription>
                </Alert>
                <div className="grid grid-cols-1 gap-2 rounded-lg bg-muted p-3 max-h-48 overflow-y-auto sm:grid-cols-2">
                  {backupCodes.map((code, index) => (
                    <div
                      key={index}
                      className="flex items-center gap-1 p-1.5 bg-background rounded border"
                    >
                      <span className="font-mono text-xs flex-1">{code}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 flex-shrink-0"
                        onClick={() => copyToClipboard(code, index)}
                        aria-label={t("Copy to clipboard")}
                      >
                        {copiedIndex === index ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
              <FormDialogFooter className="grid-flow-row gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={copyAllCodes}
                >
                  <Copy className="h-4 w-4 mr-2" />
                  {t("Copy All Codes")}
                </Button>
                <Button
                  type="button"
                  onClick={handleFinishSetup}
                >
                  <Check className="h-4 w-4" />
                  {t("I've Saved My Codes")}
                </Button>
              </FormDialogFooter>
            </>
          )}
        </FormDialogShell>
      </Dialog>

      {/* Disable Dialog */}
      <Dialog open={showDisableDialog} onOpenChange={setShowDisableDialog}>
        <FormDialogShell
          contentClassName="max-w-lg"
          title={t("Disable Two-Factor Authentication")}
          description={t("Enter your password to disable 2FA")}
        >
          <div className="space-y-4">
            <Field>
              <FieldLabel htmlFor="disable-password">
                {t("Password")}
              </FieldLabel>
              <Input
                id="disable-password"
                type="password"
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleDisable()}
                placeholder={t("Enter your password")}
              />
            </Field>
            <Alert>
              <div className="flex items-center gap-3">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                <AlertDescription className="flex-1">
                  {t(
                    "Your account will be less secure without two-factor authentication",
                  )}
                </AlertDescription>
              </div>
            </Alert>
          </div>
          <FormDialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setShowDisableDialog(false);
                setDisablePassword("");
              }}
            >
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDisable}
              disabled={disableLoading}
            >
              {disableLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldOff className="h-4 w-4" />
              )}
              {disableLoading ? t("Disabling...") : t("Disable 2FA")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>

      {/* Backup Codes Display Dialog */}
      <Dialog
        open={showBackupCodesDialog}
        onOpenChange={setShowBackupCodesDialog}
      >
        <FormDialogShell
          contentClassName="max-w-xl"
          title={t("Your New Backup Codes")}
          description={t(
            "Save these codes in a secure location. Your old codes are now invalid.",
          )}
        >
          <div className="grid grid-cols-1 gap-2 rounded-lg bg-muted p-4 max-h-64 overflow-y-auto sm:grid-cols-2">
            {backupCodes.map((code, index) => (
              <div
                key={index}
                className="flex items-center gap-2 p-2 bg-background rounded border"
              >
                <span className="font-mono text-sm flex-1">{code}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={() => copyToClipboard(code, index)}
                  aria-label={t("Copy to clipboard")}
                >
                  {copiedIndex === index ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </Button>
              </div>
            ))}
          </div>
          <FormDialogFooter className="grid-flow-row gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={copyAllCodes}
            >
              <Copy className="h-4 w-4 mr-2" />
              {t("Copy All Codes")}
            </Button>
            <Button
              type="button"
              onClick={() => {
                setShowBackupCodesDialog(false);
                setBackupCodes([]);
              }}
            >
              <Check className="h-4 w-4" />
              {t("Done")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>

      {/* Regenerate Backup Codes Dialog */}
      <Dialog
        open={showRegenerateDialog}
        onOpenChange={(open) => {
          setShowRegenerateDialog(open);
          if (!open) setRegeneratePassword("");
        }}
      >
        <FormDialogShell
          contentClassName="max-w-lg"
          title={t("Regenerate Backup Codes")}
          description={t("Enter your password to generate new backup codes:")}
        >
          <div className="space-y-4">
            <Field>
              <FieldLabel htmlFor="regenerate-password">
                {t("Password")}
              </FieldLabel>
              <Input
                id="regenerate-password"
                type="password"
                value={regeneratePassword}
                onChange={(e) => setRegeneratePassword(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" && handleRegenerateBackupCodes()
                }
                placeholder={t("Enter your password")}
              />
            </Field>
          </div>
          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowRegenerateDialog(false)}
            >
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              onClick={handleRegenerateBackupCodes}
              disabled={regenerateLoading}
            >
              {regenerateLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              {regenerateLoading ? t("Generating...") : t("Regenerate")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </>
  );
};

export default MFASettingsCard;
