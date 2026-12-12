// The one desktop gate: a desktop-only component reads the shell's API itself and
// renders nothing in the dev web build, so callers never pass it the API or
// branch on `desktop`. Tests pass their own `api`.
import type { ComponentType } from "react";

import { desktop } from "@/lib/desktop";
import type { KleafDesktop } from "@/shared/desktop-contract";

export type DesktopProps = { api: KleafDesktop };

export function desktopOnly<P extends object>(Inner: ComponentType<P & DesktopProps>) {
  function DesktopOnly({ api = desktop, ...props }: P & { api?: KleafDesktop }) {
    return api ? <Inner {...(props as P)} api={api} /> : null;
  }
  DesktopOnly.displayName = `DesktopOnly(${Inner.displayName ?? Inner.name})`;
  return DesktopOnly;
}
