import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

/**
 * What a page hands to the shell's page head (the panel's title row): its heading (the title, or a
 * detail page's breadcrumbs) and its page-level actions.
 *
 * Pages call `useSetPageHeading(...)` (through `PageHeader` or
 * `ServicePageShell`, never directly) and `useSetPageActions(<JSX>)`; Layout
 * reads both. Each lives in a small store outside React state, so a page writes
 * it without re-rendering itself and only the head re-renders when it changes.
 */

/** A list page's title is the head's h1; a detail page shows its breadcrumbs there and keeps its own heading. */
export type PageHeading = { title: ReactNode; breadcrumbs?: ReactNode };

function createSlot<T>() {
  let value: T | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T | null) {
      if (Object.is(next, value)) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
type Slot<T> = ReturnType<typeof createSlot<T>>;

// null outside the shell (a page rendered alone, as in a unit test): the page
// then draws its own heading, and its actions go nowhere.
const PageSlots = createContext<{ actions: Slot<ReactNode>; heading: Slot<PageHeading> } | null>(null);

export const PageActionsProvider = ({ children }: { children: ReactNode }) => {
  const [slots] = useState(() => ({ actions: createSlot<ReactNode>(), heading: createSlot<PageHeading>() }));
  return <PageSlots.Provider value={slots}>{children}</PageSlots.Provider>;
};

/** Writes `value` to the slot whenever it changes, and clears it when the page unmounts. */
function usePublish<T>(slot: Slot<T> | undefined, value: T) {
  useEffect(() => slot?.set(value), [slot, value]);
  useEffect(() => () => slot?.set(null), [slot]);
}

const useSlot = <T,>(slot: Slot<T> | undefined): T | null =>
  useSyncExternalStore(slot?.subscribe ?? noSubscribe, slot?.get ?? noValue);
const noSubscribe = () => () => {};
const noValue = () => null;

/** Register page-level actions to display in the page head. Actions are cleared when the page unmounts. */
export const useSetPageActions = (actions: ReactNode) => usePublish(useContext(PageSlots)?.actions, actions);

/** Read current page actions (used by Layout). */
export const usePageActions = (): ReactNode => useSlot(useContext(PageSlots)?.actions);

/**
 * Hands the page's heading to the page head. Returns whether a shell took it:
 * false means the page must draw the heading itself.
 */
export const useSetPageHeading = (title: ReactNode, breadcrumbs?: ReactNode): boolean => {
  const slots = useContext(PageSlots);
  // One object per distinct title and breadcrumbs, so the store only hears of a real change.
  const heading = useMemo(() => ({ title, breadcrumbs }), [title, breadcrumbs]);
  usePublish(slots?.heading, heading);
  return slots !== null;
};

/** Read the current page heading (used by Layout). */
export const usePageHeading = (): PageHeading | null => useSlot(useContext(PageSlots)?.heading);
