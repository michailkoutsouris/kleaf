import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getLanguage,
  LANGUAGES,
  setLanguage,
  subscribeLanguage,
  t,
  translationKeyParity,
  translationPlaceholderMismatches,
} from "@/lib/i18n";

import beforeSplitJson from "./i18n.before-split.json";

// What t() returned for every key, in each language, from the single
// translation module, just before it was split into one file per language.
// Frozen on purpose: change an entry only when a later change means to change
// that text.
const beforeSplit: Record<"el" | "en", Record<string, string>> = beforeSplitJson;

afterEach(() => {
  vi.restoreAllMocks();
  setLanguage("en");
  sessionStorage.clear();
  localStorage.clear();
});

describe("translations", () => {
  it.each(["el", "en"] as const)(
    "resolves every key in %s exactly as before the split",
    (lang) => {
      setLanguage(lang);
      const changed = Object.entries(beforeSplit[lang])
        .filter(([key, text]) => t(key) !== text)
        .map(([key, text]) => ({ key, before: text, now: t(key) }));

      expect(changed).toEqual([]);
    },
  );

  it.each(["el", "en"] as const)("falls back to the key itself in %s", (lang) => {
    setLanguage(lang);
    expect(t("A key nobody has translated")).toBe("A key nobody has translated");
  });
});

describe("language switching", () => {
  it("applies, remembers and announces the chosen language", () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeLanguage(onChange);

    setLanguage("el");
    unsubscribe();

    expect(getLanguage()).toBe("el");
    expect(sessionStorage.getItem("language")).toBe("el");
    expect(localStorage.getItem("language")).toBe("el");
    expect(document.documentElement.lang).toBe("el");
    expect(document.documentElement.getAttribute("data-language")).toBe("el");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("tells the desktop shell, whose own dialogs follow it", () => {
    const setDesktopLanguage = vi.fn();
    vi.stubGlobal("korvinDesktop", { setLanguage: setDesktopLanguage });

    setLanguage("fr");

    expect(setDesktopLanguage).toHaveBeenCalledWith("fr");
  });

  // The computer's preferred languages (navigator.languages) apply only until
  // a language is chosen; a computer language that doesn't ship falls back to English.
  it.each([
    { session: "en", local: "el", os: ["de-DE"], starts: "en" },
    { session: null, local: "en", os: ["de-DE"], starts: "en" },
    { session: null, local: "de", os: ["el-GR"], starts: "de" },
    { session: null, local: "it", os: ["en-US"], starts: "it" },
    { session: null, local: null, os: ["el-GR"], starts: "el" },
    { session: null, local: null, os: ["en-US"], starts: "en" },
    { session: null, local: null, os: ["de-AT"], starts: "de" },
    { session: null, local: null, os: ["fr-CA"], starts: "fr" },
    { session: null, local: null, os: ["es-MX"], starts: "es" },
    { session: null, local: null, os: ["it-CH"], starts: "it" },
    { session: null, local: null, os: ["pt-BR", "es-ES"], starts: "es" },
    { session: null, local: null, os: ["pt-BR"], starts: "en" },
    { session: "xx", local: "xx", os: ["pt-BR"], starts: "en" },
    { session: null, local: null, os: [], starts: "en" },
  ])(
    "starts in $starts with session=$session, local=$local and computer=$os",
    async ({ session, local, os, starts }) => {
      if (session) sessionStorage.setItem("language", session);
      if (local) localStorage.setItem("language", local);
      vi.spyOn(navigator, "languages", "get").mockReturnValue(os);
      vi.resetModules();

      const fresh = await import("@/lib/i18n");

      expect(fresh.getLanguage()).toBe(starts);
      expect(document.documentElement.lang).toBe(starts);
    },
  );
});

// The boot script index.html loads to apply the remembered language before the
// app's code loads.
const bootScript = readFileSync("public/boot.js", "utf8");
const runBootScript = () => new Function(bootScript)();

describe("the boot script", () => {
  it.each(Object.keys(LANGUAGES))("keeps a chosen %s across a restart", (lang) => {
    localStorage.setItem("language", lang);
    localStorage.setItem("korvin:visual-preferences", JSON.stringify({ language: lang }));

    runBootScript();

    expect(localStorage.getItem("language")).toBe(lang);
    expect(sessionStorage.getItem("language")).toBe(lang);
    expect(document.documentElement.lang).toBe(lang);
  });

  it("knows exactly the shipped languages", () => {
    const shipped = JSON.parse(bootScript.match(/var shipped = (\[[^\]]*\]);/)?.[1] ?? "[]");
    expect(shipped).toEqual(Object.keys(LANGUAGES));
  });

  it("stores no language until one is chosen, so the computer's language applies", () => {
    runBootScript();

    expect(localStorage.getItem("language")).toBeNull();
    expect(sessionStorage.getItem("language")).toBeNull();
  });
});

describe("translation key parity", () => {
  it("lists the keys a language lacks and adds compared with English", () => {
    const parity = translationKeyParity({
      en: { Save: "Save", Close: "Close" },
      el: { Save: "Αποθήκευση", Open: "Άνοιγμα" },
    });

    expect(parity).toEqual({ el: { missing: ["Close"], extra: ["Open"] } });
  });

  // Known untranslated strings go under a language's `missing`, so they stay
  // visible and a newly added key still fails until every language has it.
  // Every shipped language translates every English key.
  it("keeps every shipped language in step with English", () => {
    const inStep = { missing: [], extra: [] };
    expect(translationKeyParity()).toEqual({
      el: inStep,
      de: inStep,
      fr: inStep,
      es: inStep,
      it: inStep,
    });
  });
});

describe("translation placeholders", () => {
  it("lists, per language, the strings whose placeholders differ from English", () => {
    const mismatches = translationPlaceholderMismatches({
      en: { "Line {{index}}": "Line {{index}}", "In {min} minutes": "In {min} minutes" },
      de: { "Line {{index}}": "Zeile {{line}}", "In {min} minutes": "In {min} Minuten" },
    });

    expect(mismatches).toEqual({ de: ["Line {{index}}"] });
  });

  it("keeps every English placeholder in every shipped language", () => {
    expect(translationPlaceholderMismatches()).toEqual({
      el: [],
      de: [],
      fr: [],
      es: [],
      it: [],
    });
  });
});
