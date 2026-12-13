// The app's providers for a window test: the shared query client (cleared after
// every test of a file that imports this one) and a business (test/business.tsx), e.g.
//   renderInApp(<CustomerDialog open onClose={onClose} />, { business: { country: "DE" } });
// Full pages mount through `renderPage`, which adds the router, PageActionsProvider and PageHead.
import { QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach } from "vitest";

import { PageActionsProvider, usePageActions, usePageHeading } from "@/context/PageActionsContext";
import { queryClient } from "@/lib/query-client";
import { businessWrapper } from "@/test/business";

type Business = Parameters<typeof businessWrapper>[0];

afterEach(() => queryClient.clear());

/** Minimal shell page head for tests: renders the heading (or breadcrumbs) and actions registered by the page. */
function TestPageHead() {
  const heading = usePageHeading();
  const actions = usePageActions();
  if (!heading && !actions) return null;
  return (
    <header aria-label="Page head">
      {heading?.breadcrumbs ?? (heading ? <h1>{heading.title}</h1> : null)}
      {actions}
    </header>
  );
}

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

/** A page rendered inside the app's providers, a MemoryRouter, PageActionsProvider and TestPageHead. */
export const renderPage = (
  ui: ReactElement,
  {
    business,
    initialEntries,
    ...options
  }: Omit<RenderOptions, "wrapper"> & { business?: Business; initialEntries?: string[] } = {},
) =>
  renderInApp(
    <PageActionsProvider>
      <MemoryRouter initialEntries={initialEntries}>
        <TestPageHead />
        {ui}
      </MemoryRouter>
    </PageActionsProvider>,
    { business, ...options },
  );
