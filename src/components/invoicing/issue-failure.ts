// The toast for a business document that could not be issued. When the
// business profile lacks details an issued document prints, it names them and
// leads to the business profile: the app asks for them only at issue.
import { t } from "@/lib/i18n";
import { RpcError } from "@/lib/rpc-client";

const ISSUER_DETAILS: Record<string, string> = {
  companyName: "Company Name",
  taxId: "Tax ID",
  street: "Street",
  city: "City",
  postalCode: "Postal Code",
};

export const BUSINESS_PROFILE_PATH = "/settings/organization";

export function issueFailureToast(title: string, error: unknown, openBusinessProfile: () => void) {
  if (error instanceof RpcError && error.code === "BUSINESS_PROFILE_INCOMPLETE") {
    const missing = ((error.details as { missing?: string[] } | undefined)?.missing ?? []).map((field) => t(ISSUER_DETAILS[field] ?? field));
    return {
      title,
      description: t("Fill in your business profile to issue documents: {{details}}. You can save this one as a draft meanwhile.").replace(
        "{{details}}",
        missing.join(", "),
      ),
      variant: "destructive" as const,
      action: { label: t("Business profile"), onClick: openBusinessProfile },
    };
  }
  return { title, description: error instanceof Error ? error.message : t("Please try again."), variant: "destructive" as const };
}
