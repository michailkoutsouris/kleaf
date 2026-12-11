// A business for component tests: wraps the tree in the business context
// (context/BusinessContext.tsx) with the given settings, e.g.
//   render(ui, { wrapper: businessWrapper({ country: "DE" }) });
import type { ReactNode } from "react";

import { BusinessContext, businessOf } from "@/context/BusinessContext";

type TestSettings = Parameters<typeof businessOf>[0];

export const businessWrapper =
  (settings: TestSettings) =>
  ({ children }: { children: ReactNode }) => <BusinessContext.Provider value={businessOf(settings)}>{children}</BusinessContext.Provider>;

/** `ui` inside the business `settings` describe. */
export const inBusiness = (ui: ReactNode, settings: TestSettings) => businessWrapper(settings)({ children: ui });
