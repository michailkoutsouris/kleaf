import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

/**
 * Split-context pattern for page-level navbar actions.
 *
 * Pages call `useSetPageActions(<JSX>)` to register their primary action
 * buttons (Add, Refresh, etc.).  Layout calls `usePageActions()` to render
 * them in the top-right area of the navbar.
 *
 * Two separate contexts avoid re-render loops: pages only consume the
 * stable setter, while Layout only consumes the value.
 */

// Setter context – value is the stable `setState` function from useState,
// so consumers that only write never re-render on action changes.
const SetPageActionsContext = createContext<(actions: ReactNode) => void>(
  () => {},
);

// Value context – only consumed by Layout to read current actions.
const PageActionsValueContext = createContext<ReactNode>(null);

export const PageActionsProvider = ({ children }: { children: ReactNode }) => {
  const [actions, setActions] = useState<ReactNode>(null);

  return (
    <SetPageActionsContext.Provider value={setActions}>
      <PageActionsValueContext.Provider value={actions}>
        {children}
      </PageActionsValueContext.Provider>
    </SetPageActionsContext.Provider>
  );
};

/**
 * Register page-level actions to display in the navbar.
 * Call from any authenticated page component.  Actions are automatically
 * cleared when the component unmounts.
 */
export const useSetPageActions = (actions: ReactNode) => {
  const setActions = useContext(SetPageActionsContext);

  // Sync actions into context on every render so that changes to loading
  // state, disabled flags, etc. are reflected immediately.  The cleanup
  // clears actions when the page unmounts (route change).
  useEffect(() => {
    setActions(actions);
    return () => setActions(null);
  });
};

/** Read current page actions (used by Layout). */
export const usePageActions = (): ReactNode => {
  return useContext(PageActionsValueContext);
};
