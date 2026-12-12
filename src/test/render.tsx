// The app's providers for a window test: the shared query client (cleared after
// every test of a file that imports this one) and a business (test/business.tsx), e.g.
//   renderInApp(<CustomerDialog open onClose={onClose} />, { business: { country: "DE" } });
// A page that needs a router or page actions wraps `ui` in them itself.
import { QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach } from "vitest";

import { queryClient } from "@/lib/query-client";
import { businessWrapper } from "@/test/business";

type Business = Parameters<typeof businessWrapper>[0];

afterEach(() => queryClient.clear());

/** The providers as a `wrapper` (for render or renderHook); `business` defaults to one with no settings yet. */
export function appWrapper(business: Business = {}) {
  const Business = businessWrapper(business);
  return function AppProviders({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <Business>{children}</Business>
      </QueryClientProvider>
    );
  };
}

/** `ui` rendered inside the app's providers. */
export const renderInApp = (ui: ReactElement, { business, ...options }: Omit<RenderOptions, "wrapper"> & { business?: Business } = {}) =>
  render(ui, { ...options, wrapper: appWrapper(business) });
