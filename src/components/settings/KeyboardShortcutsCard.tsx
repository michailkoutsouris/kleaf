import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { useKeyboardMacro } from "@/context/KeyboardMacroContext";
import { MASTER_KEYS, type MasterKey } from "@/lib/keyboard-macros";
import { t } from "@/lib/i18n";

/** Display labels covering both platform names for each modifier. */
const MASTER_KEY_LABELS: Record<MasterKey, string> = {
  alt: "Alt / Option",
  meta: "Cmd / Win",
  control: "Ctrl",
};

const MacroHint = ({ chip, children }: { chip: string; children: string }) => (
  <div className="flex items-start gap-2.5 text-sm">
    <span className="korvin-macro-key shrink-0" aria-hidden="true">
      {chip}
    </span>
    <p className="text-muted-foreground">{children}</p>
  </div>
);

/**
 * A small Account Settings section to remap the keyboard macro suite's master
 * key. Only the master key is configurable — the number→page, letter→page and
 * letter→tab assignments are fixed. Stored per-device via the macro context.
 */
const KeyboardShortcutsCard = () => {
  const { masterKey, setMasterKey, tabLetters } = useKeyboardMacro();

  return (
    <SettingsSection
      title={t("Keyboard shortcuts")}
      description={t(
        "Hold the master key to reveal shortcuts, then press a key to jump.",
      )}
    >
      <SettingsPanel>
        {/* border-b-0: the hints below are a continuation of this row, not a
            separate setting, so they share one uninterrupted block. */}
        <SettingsRow
          className="border-b-0"
          title={t("Master key")}
          description={t(
            "Saved on this device. With Cmd or Ctrl the tab letters start at E — the browser reserves Cmd/Ctrl+Q and W, so they can never be used.",
          )}
        >
          <SegmentedControl
            value={masterKey}
            onValueChange={setMasterKey}
            ariaLabel={t("Master key")}
            items={MASTER_KEYS.map((key) => ({
              value: key,
              label: MASTER_KEY_LABELS[key],
              content: MASTER_KEY_LABELS[key],
            }))}
          />
        </SettingsRow>

        <div className="space-y-2 px-4 pb-4 sm:px-5">
          <MacroHint chip="1">
            {t(
              "While held, number keys open the operations pages (top to bottom); D opens Dashboard and B opens the B.R.O. Agent.",
            )}
          </MacroHint>
          <MacroHint chip={tabLetters[0]}>
            {t(
              "The letter row switches the current page's tabs, left to right.",
            )}
          </MacroHint>
          <MacroHint chip="⌫">
            {t(
              "Backspace jumps back to the previous page; hold it to peek and release to snap back.",
            )}
          </MacroHint>
        </div>
      </SettingsPanel>
    </SettingsSection>
  );
};

export default KeyboardShortcutsCard;
