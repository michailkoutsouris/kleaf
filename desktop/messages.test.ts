// The main process's dialogs, menu, notifications and replies speak the
// window's language (AGENTS.md: user-facing strings go through t()).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { en } from "../src/lib/translations/en";
import { MENU_COMMANDS } from "../src/shared/desktop-contract";
import { pickLanguage, translate } from "./messages";

describe("the main process's messages", () => {
  it("are in the interface language, and in English where it has no text", () => {
    expect(translate("el", "Choose a backup first.")).toBe("Επιλέξτε πρώτα ένα αντίγραφο ασφαλείας.");
    expect(translate("de", "The automatic backup failed")).not.toBe("The automatic backup failed");
    expect(translate("en", "The automatic backup failed")).toBe("The automatic backup failed");
    expect(translate("pt", "The automatic backup failed")).toBe("The automatic backup failed");
    expect(translate("el", "Not a key at all")).toBe("Not a key at all");
  });

  it("take the window's language, else the computer's first one that ships, else English", () => {
    expect(pickLanguage(["fr", "de-DE"])).toBe("fr");
    expect(pickLanguage([undefined, "pt-BR", "de-AT", "el"])).toBe("de");
    expect(pickLanguage([undefined, "ja-JP"])).toBe("en");
  });

  it("each have their English key in the translation files", () => {
    const sources = ["main.ts", "ipc.ts", "session.ts", "service-client.ts", "attention-notice.ts", "keyring.ts", "updates.ts"].map((file) =>
      readFileSync(new URL(file, import.meta.url), "utf8"),
    );
    const shown = sources.flatMap((source) => [
      ...[...source.matchAll(/\b(?:t|invalid)\(\s*"([^"]+)"/g)].map(([, key]) => key),
      ...[...source.matchAll(/message: "([^"]+)"/g)].map(([, key]) => key),
      ...[...source.matchAll(/^const [A-Z_]+ = "([^"]+)";/gm)].map(([, key]) => key),
      ...[...source.matchAll(/refused?\(\s*\d+,\s*"[A-Z_]+",\s*"([^"]+)"/g)].map(([, key]) => key),
    ]);
    expect(shown.length).toBeGreaterThan(30);
    expect(shown.filter((key) => !(key in en))).toEqual([]);
    expect(MENU_COMMANDS.map(({ label }) => label).filter((key) => !(key in en))).toEqual([]);
  });
});
