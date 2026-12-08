import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { createPortal } from "react-dom";

type UniversalLoaderReason = "reload-boundary" | "navigation";

interface UniversalLoaderContextType {
  active: boolean;
  showLoader: (reason: UniversalLoaderReason) => void;
  hideLoader: (reason: UniversalLoaderReason) => void;
  reloadWithLoader: (reason?: UniversalLoaderReason) => Promise<void>;
}

const UniversalLoaderContext = createContext<UniversalLoaderContextType | undefined>(
  undefined,
);

/**
 * Universal loader overlay.
 *
 * Always in the dark theme (the `dark` class on its root gives it the dark
 * tokens whatever the window's theme), so it matches the boot loader in
 * index.html and never flashes when the theme changes behind it.
 *
 * Must match the boot loader in index.html:
 *   background: the dark --background (210 11% 3.5%)
 *   spinner:    Fade Arc, the dark --muted-foreground, h-7, below logo
 *   gap:        1.25rem (gap-5)
 *   logo:       h-10 (2.5rem), accent variant, animate-pulse
 */
const UniversalLoaderOverlay = ({ visible }: { visible: boolean }) => {
  if (!visible || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      className="dark fixed inset-0 z-loader flex items-center justify-center bg-background"
    >
      <div className="flex flex-col items-center gap-5">
        <div className="animate-pulse">
          <img
            src="/logo-accent.svg"
            alt="kleaf"
            className="h-10 w-auto select-none"
            draggable={false}
          />
        </div>
        <LoadingSpinner className="h-7 w-7 text-muted-foreground" />
      </div>
    </div>,
    document.body,
  );
};

export const UniversalLoaderProvider = ({ children }: { children: ReactNode }) => {
  const [activeReasons, setActiveReasons] = useState<Set<UniversalLoaderReason>>(
    () => new Set(),
  );
  const isActive = activeReasons.size > 0;

  // Preload logo assets on mount so the React overlay renders instantly.
  useEffect(() => {
    const logo = new Image();
    logo.src = "/logo-accent.svg";
  }, []);

  // Retire the HTML boot loader once the React overlay is ready to take over.
  // We wait until a loader reason is active (isActive=true) so there is no
  // flash of unstyled page between the boot loader fading out and the React
  // overlay fading in. If no reason fires within 0.8s, retire it anyway.
  useEffect(() => {
    const bootLoader = document.getElementById("boot-loader");
    if (!bootLoader) return;

    if (isActive) {
      // React overlay is showing — safe to remove boot loader immediately
      bootLoader.remove();
      return;
    }

    // Fallback: if no loader reason fires soon, remove the boot loader so it
    // doesn't block the app indefinitely.
    const timer = setTimeout(() => {
      bootLoader.classList.add("boot-hiding");
      setTimeout(() => bootLoader.remove(), 100);
    }, 800);
    return () => clearTimeout(timer);
  }, [isActive]);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    const { documentElement, body } = document;
    const previousHtmlOverflow = documentElement.style.overflow;
    const previousBodyOverflow = body.style.overflow;
    const previousBodyTouchAction = body.style.touchAction;

    if (isActive) {
      documentElement.style.overflow = "hidden";
      body.style.overflow = "hidden";
      body.style.touchAction = "none";
    }

    return () => {
      documentElement.style.overflow = previousHtmlOverflow;
      body.style.overflow = previousBodyOverflow;
      body.style.touchAction = previousBodyTouchAction;
    };
  }, [isActive]);

  const showLoader = useCallback((reason: UniversalLoaderReason) => {
    setActiveReasons((prev) => {
      const next = new Set(prev);
      next.add(reason);
      return next;
    });
  }, []);

  const hideLoader = useCallback((reason: UniversalLoaderReason) => {
    setActiveReasons((prev) => {
      const next = new Set(prev);
      next.delete(reason);
      return next;
    });
  }, []);

  const reloadWithLoader = useCallback(
    async (reason: UniversalLoaderReason = "reload-boundary") => {
      showLoader(reason);
      if (typeof document !== "undefined") {
        document.documentElement.setAttribute("data-theme-transition", "true");
      }
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => resolve());
        });
      });
      const location = window.location;
      const separator = location.search ? "&" : "?";
      location.replace(
        `${location.pathname}${location.search}${separator}update=${Date.now()}${location.hash}`,
      );
    },
    [showLoader],
  );

  const value = useMemo(
    () => ({
      active: isActive,
      showLoader,
      hideLoader,
      reloadWithLoader,
    }),
    [hideLoader, isActive, reloadWithLoader, showLoader],
  );

  return (
    <UniversalLoaderContext.Provider value={value}>
      {children}
      <UniversalLoaderOverlay visible={isActive} />
    </UniversalLoaderContext.Provider>
  );
};

export const useUniversalLoader = () => {
  const context = useContext(UniversalLoaderContext);
  if (!context) {
    throw new Error("useUniversalLoader must be used within UniversalLoaderProvider");
  }
  return context;
};
