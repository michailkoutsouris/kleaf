import { Component } from "react";
import type { ReactNode, ErrorInfo } from "react";

import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { Sentry } from "@/lib/sentry";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

const AUTH_ERROR_PATTERNS = [
  "unauthorized",
  "unauthenticated",
  "not authenticated",
  "session expired",
  "invalid session",
  "401",
];

function isAuthError(error: Error): boolean {
  const message = error.message.toLowerCase();
  return AUTH_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

/**
 * Catches Convex query errors (e.g. missing deployed functions) so the app
 * keeps rendering instead of showing a blank screen.
 *
 * Auth-related errors (401, session expired) are detected and surfaced as a
 * redirect signal instead of the generic retry UI, preventing a state where
 * the session monitor (LiveSyncProvider) is unmounted.
 */
export class ConvexErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn(
      "[ConvexErrorBoundary] Caught error — live sync disabled:",
      error.message,
      info.componentStack,
    );

    // React render errors never reach window.onerror — report them here
    // (skipping auth errors, which are an expected redirect flow, not a bug).
    if (!isAuthError(error)) {
      Sentry.captureException(error, {
        contexts: { react: { componentStack: info.componentStack } },
      });
    }

    // If this looks like an auth failure, broadcast so AuthContext can handle
    // it (e.g. force session refresh → redirect to login). This avoids
    // showing the static retry UI for what is actually a session problem.
    if (isAuthError(error)) {
      window.dispatchEvent(new Event("korvin:convex-auth-error"));
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-6 text-center">
          <div className="rounded-lg border border-destructive/30 bg-destructive/8 p-6">
            <h2 className="mb-2 text-lg font-semibold text-foreground">
              {t("Unable to load this section")}
            </h2>
            <p className="mb-4 text-sm text-muted-foreground">
              {t(
                "A connection issue prevented the page from loading. This is usually temporary.",
              )}
            </p>
            <Button type="button" onClick={this.handleRetry}>
              {t("Try again")}
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
