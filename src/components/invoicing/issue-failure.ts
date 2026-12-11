// The toast for a business document that could not be issued. When the
// business profile lacks details an issued document prints, it names them and
// leads to the business profile: the app asks for them only at issue.
import { t } from "@/lib/i18n";
import { RpcError } from "@/lib/rpc-client";
import { taxIdLabel } from "@/lib/tax-id-warning";
import { toastLinks } from "@/lib/toast-actions";
import { ISSUER_DETAILS, type IssuerDetail } from "@/shared/business-documents";

/** A missing issuer detail as the business profile labels it: the tax ID by the business country's name for it. */
const detailLabel = (field: string, businessCountry: string | undefined) =>
  field === "taxId"
    ? taxIdLabel(businessCountry)
    : t(Object.hasOwn(ISSUER_DETAILS, field) ? ISSUER_DETAILS[field as IssuerDetail] : field);

/** `businessCountry` (alpha-2) names the tax ID as that country does. */
export function issueFailureToast(title: string, error: unknown, businessCountry: string | undefined) {
  if (error instanceof RpcError && error.code === "BUSINESS_PROFILE_INCOMPLETE") {
    const missing = ((error.details as { missing?: string[] } | undefined)?.missing ?? []).map((field) => detailLabel(field, businessCountry));
    return {
      title,
      description: t("Fill in your business profile to issue documents: {{details}}. You can save this one as a draft meanwhile.", {
        details: missing.join(", "),
      }),
      variant: "destructive" as const,
      actions: [toastLinks.businessProfile()],
    };
  }
  return { title, description: error instanceof Error ? error.message : t("Please try again."), variant: "destructive" as const };
}
