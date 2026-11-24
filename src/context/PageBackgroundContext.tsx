import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

/**
 * Split-context pattern for the page-level background that the persistent
 * Layout's `<main>` reads.
 *
 * Background: now that `<Layout>` is hoisted above the routes (so the sidebar
 * doesn't unmount on navigation), individual pages can no longer pass
 * `backgroundClassName` as a prop. Instead they call `useSetPageBackground(...)`
 * to register their accent class, and Layout reads it via `usePageBackground()`.
 *
 * Two contexts (setter + value) avoid re-render loops: pages only consume the
 * stable setter, while Layout only consumes the value.
 *
 * Mirrors `PageActionsContext` so the pattern stays consistent across page-
 * level state hooked into Layout (actions, background, ...).
 */

type PageBackground = {
  /** Tailwind utility classes appended to the layout's `<main>`. */
  className?: string | null;
  /** Inline `background-image` value (gradient, etc.). */
  gradient?: string | null;
  /** URL for an inline `background-image` image. */
  image?: string | null;
};

const SetPageBackgroundContext = createContext<
  (background: PageBackground | null) => void
>(() => {});

const PageBackgroundValueContext = createContext<PageBackground | null>(null);

export const PageBackgroundProvider = ({
  children,
}: {
  children: ReactNode;
}) => {
  const [background, setBackground] = useState<PageBackground | null>(null);

  return (
    <SetPageBackgroundContext.Provider value={setBackground}>
      <PageBackgroundValueContext.Provider value={background}>
        {children}
      </PageBackgroundValueContext.Provider>
    </SetPageBackgroundContext.Provider>
  );
};

/**
 * Register the page-level background. Called from any authenticated page.
 * The background is automatically cleared when the page unmounts.
 *
 * Pass `null` (or omit the argument) to leave the layout with its default
 * background. Stable primitive deps keep the effect quiet across re-renders.
 */
export const useSetPageBackground = (
  className?: string | null,
  gradient?: string | null,
  image?: string | null,
) => {
  const setBackground = useContext(SetPageBackgroundContext);

  useEffect(() => {
    if (!className && !gradient && !image) {
      setBackground(null);
    } else {
      setBackground({ className, gradient, image });
    }
    return () => {
      setBackground(null);
    };
  }, [setBackground, className, gradient, image]);
};

/** Read the current page background (used by Layout). */
export const usePageBackground = (): PageBackground | null => {
  return useContext(PageBackgroundValueContext);
};

export type { PageBackground };
