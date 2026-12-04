import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_MASTER_KEY,
  MASTER_KEY_STORAGE_KEY,
  hasMasterModifier,
  hasOnlyMasterModifier,
  isMasterKeyEvent,
  isModalOpen,
  isTextEntryElement,
  masterKeySymbol,
  readMasterKey,
  tabLettersForMaster,
  writeMasterKey,
  type MasterKey,
} from "@/lib/keyboard-macros";
import { desktop } from "@/lib/desktop";

type KeyboardMacroContextValue = {
  /** True while the configured master modifier is held on its own. */
  macroActive: boolean;
  /** The configured master modifier (device-local). */
  masterKey: MasterKey;
  setMasterKey: (masterKey: MasterKey) => void;
  /** The tab-shortcut letters for the current master (Cmd/Ctrl skip Q/W —
   *  the browser owns Cmd+Q and Cmd/Ctrl+W and a page cannot cancel them). */
  tabLetters: readonly string[];
};

/**
 * The default keeps standalone consumers usable without a provider.
 */
const DEFAULT_VALUE: KeyboardMacroContextValue = {
  macroActive: false,
  masterKey: DEFAULT_MASTER_KEY,
  setMasterKey: () => {},
  tabLetters: tabLettersForMaster(DEFAULT_MASTER_KEY),
};

const KeyboardMacroContext =
  createContext<KeyboardMacroContextValue>(DEFAULT_VALUE);

/**
 * Owns ONLY the master-key configuration and the held/released state. It does
 * not perform any navigation or tab switching. Layout owns those actions.
 */
export function KeyboardMacroProvider({ children }: { children: ReactNode }) {
  const [masterKey, setMasterKeyState] = useState<MasterKey>(readMasterKey);
  const [macroActive, setMacroActive] = useState(false);
  const masterKeyRef = useRef(masterKey);
  // Mirrors `macroActive` synchronously so the keydown handler can branch on the
  // current held-state without an impure read inside a setState updater.
  const activeRef = useRef(false);
  // Whether any non-master key was pressed during this hold. A "clean tap"
  // (master pressed and released with nothing in between) is what we suppress
  // to stop a lone Alt from focusing the browser menu bar.
  const holdUsedRef = useRef(false);

  const setActive = useCallback((next: boolean) => {
    if (activeRef.current === next) {
      return;
    }
    activeRef.current = next;
    setMacroActive(next);
  }, []);

  const applyMasterKey = useCallback((next: MasterKey) => {
    masterKeyRef.current = next;
    setMasterKeyState(next);
    setActive(false);
    holdUsedRef.current = false;
  }, [setActive]);

  const setMasterKey = useCallback((next: MasterKey) => {
    writeMasterKey(next);
    applyMasterKey(next);
  }, [applyMasterKey]);

  useEffect(() => {
    const syncMasterKey = (event: StorageEvent) => {
      if (event.key === MASTER_KEY_STORAGE_KEY || event.key === null) {
        applyMasterKey(readMasterKey());
      }
    };
    window.addEventListener("storage", syncMasterKey);
    return () => window.removeEventListener("storage", syncMasterKey);
  }, [applyMasterKey]);

  useEffect(() => {
    const deactivate = () => {
      setActive(false);
      holdUsedRef.current = false;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const key = masterKeyRef.current;

      if (isMasterKeyEvent(key, event)) {
        // Track the hold only where a mapped shortcut can act.
        if (
          !hasOnlyMasterModifier(key, event) ||
          isTextEntryElement(document.activeElement) ||
          isModalOpen()
        ) {
          return;
        }
        holdUsedRef.current = false;
        setActive(true);
        return;
      }

      if (!activeRef.current) {
        return;
      }
      // A non-master keydown while active: if the master modifier is no longer
      // down, the keyup was missed — self-heal by clearing the held state.
      // Otherwise mark the hold "used" so the lone-tap suppression won't fire.
      if (!hasMasterModifier(key, event)) {
        setActive(false);
      } else {
        holdUsedRef.current = true;
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      const key = masterKeyRef.current;
      if (!isMasterKeyEvent(key, event)) {
        return;
      }
      // A same-named modifier may still be down (e.g. the opposite Alt) — that
      // isn't a full release.
      if (hasMasterModifier(key, event)) {
        return;
      }
      // Suppress the default of a lone master tap (Alt focusing the menu bar on
      // Windows/Linux) without touching real combos, which set holdUsed.
      if (key === "alt" && !holdUsedRef.current) {
        event.preventDefault();
      }
      deactivate();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", deactivate);
    document.addEventListener("visibilitychange", deactivate);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", deactivate);
      document.removeEventListener("visibilitychange", deactivate);
    };
  }, [setActive]);

  const value = useMemo<KeyboardMacroContextValue>(
    () => ({
      macroActive,
      masterKey,
      setMasterKey,
      tabLetters: tabLettersForMaster(masterKey),
    }),
    [macroActive, masterKey, setMasterKey],
  );

  return (
    <KeyboardMacroContext.Provider value={value}>
      {children}
    </KeyboardMacroContext.Provider>
  );
}

export function useKeyboardMacro(): KeyboardMacroContextValue {
  return useContext(KeyboardMacroContext);
}

/**
 * While the master key is held: what a shortcut's indicator prints for its key,
 * master key included ("⌥1" on a Mac, "Alt+1" elsewhere). Null while it is not held.
 */
export function useMacroLabel(): ((key: string) => string) | null {
  const { macroActive, masterKey } = useContext(KeyboardMacroContext);
  if (!macroActive) return null;
  const platform = desktop?.windowChrome.platform;
  const symbol = masterKeySymbol(masterKey, platform === "darwin" || (!platform && /Mac/.test(navigator.platform)));
  return (key) => `${symbol}${key}`;
}
