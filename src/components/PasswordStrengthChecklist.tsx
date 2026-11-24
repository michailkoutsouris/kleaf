import { Check, X } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";

interface PasswordRequirements {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
}

export function getPasswordRequirements(password: string): PasswordRequirements {
  return {
    minLength: password.length >= 10,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSpecial: /[@$!%*?&]/.test(password),
  };
}

export function allPasswordRequirementsMet(reqs: PasswordRequirements): boolean {
  return Object.values(reqs).every(Boolean);
}

export function getPasswordsMatchRequirement(
  password: string,
  confirmPassword: string,
): boolean {
  return (
    password.length > 0 &&
    confirmPassword.length > 0 &&
    password === confirmPassword
  );
}

const PasswordRequirementRow = ({
  met,
  label,
}: {
  met: boolean;
  label: string;
}) => (
  <div className="flex items-center gap-2 text-sm transition-all duration-fast ease-korvin">
    {met ? (
      <Check className="h-4 w-4 text-primary transition-all duration-150" />
    ) : (
      <X className="h-4 w-4 text-muted-foreground transition-all duration-150" />
    )}
    <span
      className={`transition-all duration-fast ease-korvin ${
        met ? "text-primary" : "text-muted-foreground"
      }`}
    >
      {label}
    </span>
  </div>
);

export function PasswordStrengthChecklist({
  requirements,
  passwordsMatch,
}: {
  requirements: PasswordRequirements;
  passwordsMatch: boolean;
}) {
  return (
    <div className="bg-muted rounded-lg p-4 border">
      <h4 className="font-semibold text-sm mb-3">
        {t("Password Requirements")}
      </h4>
      <div className="space-y-2">
        <PasswordRequirementRow met={requirements.minLength} label={t("At least 10 characters")} />
        <PasswordRequirementRow met={requirements.hasUppercase} label={t("At least one uppercase letter")} />
        <PasswordRequirementRow met={requirements.hasLowercase} label={t("At least one lowercase letter")} />
        <PasswordRequirementRow met={requirements.hasNumber} label={t("At least one number")} />
        <PasswordRequirementRow met={requirements.hasSpecial} label={t("At least one special character")} />
        <PasswordRequirementRow met={passwordsMatch} label={t("Passwords match")} />
      </div>
    </div>
  );
}
