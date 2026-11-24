import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";

import { fetchBroStatus } from "@/lib/bro-client";
import { toast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";

/**
 * B.R.O. shell state, lifted so both the navbar button (toggle + unread badge)
 * and the Layout (docked rail that pushes content on desktop) share it, and so
 * the chat panel can stay mounted once — persisting its conversation and
 * flagging unread replies while closed.
 */
interface BroContextValue {
  enabled: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  unread: boolean;
  /** Called by the panel when a reply completes; badges the icon if closed. */
  notifyReply: () => void;
  /** Cleared when the user opens/looks at the panel. */
  clearUnread: () => void;
}

const BroContext = createContext<BroContextValue | null>(null);

export function BroProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpenState] = useState(false);
  const [unread, setUnread] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchBroStatus().then((s) => {
      if (alive) setEnabled(s.enabled);
    });
    return () => {
      alive = false;
    };
  }, []);

  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    if (next) setUnread(false);
  }, []);
  const toggle = useCallback(() => setOpen(!open), [open, setOpen]);
  const clearUnread = useCallback(() => setUnread(false), []);
  // Only badge + toast when the panel is closed — an open panel already shows
  // the reply. The toast carries an action that opens the panel.
  const notifyReply = useCallback(() => {
    setOpenState((isOpen) => {
      if (!isOpen) {
        setUnread(true);
        toast({
          title: t("B.R.O. replied"),
          description: t("You have a new message from B.R.O."),
          action: { label: t("Open chat"), onClick: () => setOpen(true) },
        });
      }
      return isOpen;
    });
  }, [setOpen]);

  const value = useMemo<BroContextValue>(
    () => ({ enabled, open, setOpen, toggle, unread, notifyReply, clearUnread }),
    [enabled, open, setOpen, toggle, unread, notifyReply, clearUnread],
  );

  return <BroContext.Provider value={value}>{children}</BroContext.Provider>;
}

export function useBro(): BroContextValue {
  const ctx = useContext(BroContext);
  if (!ctx) {
    // Defensive default so a stray consumer outside the provider never crashes.
    return {
      enabled: false,
      open: false,
      setOpen: () => {},
      toggle: () => {},
      unread: false,
      notifyReply: () => {},
      clearUnread: () => {},
    };
  }
  return ctx;
}
