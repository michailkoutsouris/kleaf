import { t } from "@/lib/i18n";

const DEFAULT_REQUEST_TIMEOUT_MESSAGE =
  "The server is taking too long to respond. Please try again.";

const NETWORK_ERROR_MESSAGE =
  "Network connection lost. Please check your internet connection and try again.";

export class RequestTimeoutError extends Error {
  constructor(message = t(DEFAULT_REQUEST_TIMEOUT_MESSAGE)) {
    super(message);
    this.name = "RequestTimeoutError";
  }
}

export async function withRequestTimeout<T>(
  promise: Promise<T>,
  options: {
    timeoutMs?: number;
    message?: string;
  } = {},
) {
  const {
    timeoutMs = 15_000,
    message = t(DEFAULT_REQUEST_TIMEOUT_MESSAGE),
  } = options;

  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new RequestTimeoutError(message));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

export function toUserFacingRequestError(
  error: unknown,
  fallback = t(DEFAULT_REQUEST_TIMEOUT_MESSAGE),
) {
  if (error instanceof RequestTimeoutError) {
    return error.message;
  }

  if (error instanceof Error) {
    const normalized = error.message.toLowerCase();

    if (
      normalized.includes("missing_response") ||
      normalized.includes("verification_failed") ||
      normalized.includes("captcha verification failed") ||
      normalized.includes("please complete the security check") ||
      normalized.includes("captcha")
    ) {
      return t("Please complete the security check");
    }

    if (
      normalized.includes("failed to fetch") ||
      normalized.includes("internet disconnected") ||
      normalized.includes("networkerror") ||
      normalized.includes("load failed")
    ) {
      return t(NETWORK_ERROR_MESSAGE);
    }

    return error.message || fallback;
  }

  return fallback;
}
