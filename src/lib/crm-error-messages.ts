import { t } from "@/lib/i18n";
import { RpcError } from "@/lib/rpc-client";

export type CrmMutationAction = "save" | "update" | "delete" | "activity";

const ACTION_FALLBACKS: Record<CrmMutationAction, string> = {
  save: "We couldn't save this lead. Review the details and try again.",
  update: "We couldn't update this lead. Reload the pipeline and try again.",
  delete: "We couldn't delete this lead. Reload the pipeline and try again.",
  activity: "We couldn't log this activity. Reload the lead and try again.",
};

const TRANSLATABLE_VALIDATION_MESSAGES = new Set([
  "A lead title is required",
  "The value estimate must be zero or a positive amount",
  "The selected customer is invalid",
  "The selected customer was not found",
  "Unknown pipeline stage",
  "Activity kind must be note, call, email or meeting",
  "The activity needs a description",
  "A lead is required",
  "The linked customer no longer exists",
]);

const hasTombstoneDetail = (error: RpcError) => {
  if (!error.details || typeof error.details !== "object") return false;
  return (error.details as { tombstone?: unknown }).tombstone === true;
};

export function toCrmMutationErrorDescription(
  error: unknown,
  action: CrmMutationAction,
): string {
  const message = error instanceof Error ? error.message.trim() : "";
  const normalizedMessage = message.toLocaleLowerCase();

  if (
    normalizedMessage === "lead not found" ||
    (error instanceof RpcError && (error.status === 404 || hasTombstoneDetail(error)))
  ) {
    return t(
      "This lead was deleted by another session. Close the editor and use the latest pipeline.",
    );
  }

  if (error instanceof RpcError) {
    if (
      error.code === "VERSION_CONFLICT" ||
      error.code === "PRECONDITION_REQUIRED" ||
      error.code === "INVALID_EXPECTED_VERSION"
    ) {
      return t(
        "This lead was changed by another session. Reload the CRM page and try again.",
      );
    }

    if (error.code === "ORG_CONTEXT_CHANGED") {
      return t("Your active organization changed. Return to the CRM page and try again.");
    }

    if (error.code === "REQUEST_ABORTED") {
      return t(
        "The request was cancelled because your session or organization changed. Try again.",
      );
    }

    if (
      error.code === "OFFLINE_WRITE_DISABLED" ||
      error.code === "NETWORK_UNAVAILABLE"
    ) {
      return t("You are offline. Reconnect before changing CRM leads.");
    }

    if (error.code === "SESSION_EXPIRED" || error.status === 401) {
      return t("Your session expired. Sign in again before changing CRM leads.");
    }

    if (error.code === "FORBIDDEN" || error.status === 403) {
      return t("You do not have permission to change CRM leads.");
    }

    if (error.status === 429) {
      return t("CRM is receiving too many requests. Wait a moment and try again.");
    }

    if (error.status === 400 && TRANSLATABLE_VALIDATION_MESSAGES.has(message)) {
      return t(message);
    }
  }

  if (
    normalizedMessage.includes("failed to fetch") ||
    normalizedMessage.includes("networkerror") ||
    normalizedMessage.includes("network request failed") ||
    normalizedMessage.includes("load failed") ||
    normalizedMessage.includes("offline")
  ) {
    return t("You are offline. Reconnect before changing CRM leads.");
  }

  return t(ACTION_FALLBACKS[action]);
}
