// The main process's dialogs, menu, notifications and replies speak the
// window's language (AGENTS.md: user-facing strings go through t()).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { en } from "../src/lib/translations/en";
import { MENU_COMMANDS } from "../src/shared/desktop-contract";
import { message, pickLanguage } from "./messages";

describe("the main process's messages", () => {
  it("are in the interface language, and in English where it has no text", () => {
    expect(message("el", "Choose a backup first.")).toBe("Επιλέξτε πρώτα ένα αντίγραφο ασφαλείας.");
    expect(message("de", "The automatic backup failed")).not.toBe("The automatic backup failed");
    expect(message("en", "The automatic backup failed")).toBe("The automatic backup failed");
    expect(message("el", "Not a key at all")).toBe("Not a key at all");
    expect(message("el", "{{count}} items need attention", { count: 4 })).toBe("4 εγγραφές χρειάζονται προσοχή");
  });

  it("take the window's language, else the computer's first one that ships, else English", () => {
    expect(pickLanguage(["fr", "de-DE"])).toBe("fr");
    expect(pickLanguage([undefined, "pt-BR", "de-AT", "el"])).toBe("de");
    expect(pickLanguage([undefined, "ja-JP"])).toBe("en");
  });

  it("include the menu's File and View headers", () => {
    expect(message("el", "File")).toBe("Αρχείο");
    expect((["el", "de", "fr", "es", "it"] as const).map((language) => message(language, "View"))).toEqual(["Προβολή", "Ansicht", "Affichage", "Ver", "Visualizza"]);
  });

  it("each have their English key in the translation files", () => {
    const sources = ["main.ts", "ipc.ts", "session.ts", "service-client.ts", "attention-notice.ts", "keyring.ts", "updates.ts", "windows.ts"].map((file) =>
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
