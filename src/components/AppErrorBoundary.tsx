import { Component } from "react";
import type { ReactNode, ErrorInfo } from "react";

import { ErrorState } from "@/components/ui/state";
import { t } from "@/lib/i18n";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * Catches render errors (e.g. a malformed RPC payload) so the app keeps
 * rendering instead of showing a blank screen.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // The person sees the error state; the console keeps the cause for a bug report.
    console.error("[AppErrorBoundary]", error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <ErrorState
          className="min-h-[50vh]"
          title={t("Unable to load this section")}
          message={t("Something went wrong. Please try again.")}
          onRetry={this.handleRetry}
        />
      );
    }
    return this.props.children;
  }
}
