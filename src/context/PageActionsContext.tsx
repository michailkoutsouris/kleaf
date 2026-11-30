import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

/**
 * What a page hands to the shell's page head (the panel's title row): its heading (the title, or a
 * detail page's breadcrumbs) and its page-level actions.
 *
 * Pages call `useSetPageHeading(...)` (through `PageHeader` or
 * `ServicePageShell`, never directly) and `useSetPageActions(<JSX>)`; Layout
 * reads both. Setter and value live in separate contexts, so a page, which
 * only consumes the stable setters, never re-renders when the head does.
 */

/** A list page's title is the head's h1; a detail page shows its breadcrumbs there and keeps its own heading. */
export type PageHeading = { title: ReactNode; breadcrumbs?: ReactNode };

const SetPageActionsContext = createContext<(actions: ReactNode) => void>(
  () => {},
);
const PageActionsValueContext = createContext<ReactNode>(null);

// null outside the shell (a page rendered alone, as in a unit test): the page
// then draws its own heading.
const SetPageHeadingContext = createContext<
  ((heading: PageHeading | null) => void) | null
>(null);
const PageHeadingValueContext = createContext<PageHeading | null>(null);

export const PageActionsProvider = ({ children }: { children: ReactNode }) => {
  const [actions, setActions] = useState<ReactNode>(null);
  const [heading, setHeading] = useState<PageHeading | null>(null);

  return (
    <SetPageActionsContext.Provider value={setActions}>
      <SetPageHeadingContext.Provider value={setHeading}>
        <PageActionsValueContext.Provider value={actions}>
          <PageHeadingValueContext.Provider value={heading}>
            {children}
          </PageHeadingValueContext.Provider>
        </PageActionsValueContext.Provider>
      </SetPageHeadingContext.Provider>
    </SetPageActionsContext.Provider>
  );
};

/**
 * Register page-level actions to display in the page head. Actions are cleared
 * when the component unmounts.
 */
export const useSetPageActions = (actions: ReactNode) => {
  const setActions = useContext(SetPageActionsContext);

  // Synced on every render so loading and disabled states show at once; the
  // cleanup clears the actions when the page unmounts (route change).
  useEffect(() => {
    setActions(actions);
    return () => setActions(null);
  });
};

/** Read current page actions (used by Layout). */
export const usePageActions = (): ReactNode => {
  return useContext(PageActionsValueContext);
};

/**
 * Hands the page's heading to the page head. Returns whether a shell took it:
 * false means the page must draw the heading itself.
 */
export const useSetPageHeading = (
  title: ReactNode,
  breadcrumbs?: ReactNode,
): boolean => {
  const setHeading = useContext(SetPageHeadingContext);

  useEffect(() => {
    if (!setHeading) return;
    setHeading({ title, breadcrumbs });
    return () => setHeading(null);
  });

  return setHeading !== null;
};

/** Read the current page heading (used by Layout). */
export const usePageHeading = (): PageHeading | null => {
  return useContext(PageHeadingValueContext);
};
