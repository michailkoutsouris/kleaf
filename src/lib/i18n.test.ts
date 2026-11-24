import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getLanguage,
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

  it.each([
    { session: "en", local: "el", starts: "en" },
    { session: null, local: "en", starts: "en" },
    { session: null, local: null, starts: "el" },
    { session: "xx", local: "xx", starts: "el" },
  ])(
    "starts in $starts with session=$session and local=$local",
    async ({ session, local, starts }) => {
      if (session) sessionStorage.setItem("language", session);
      if (local) localStorage.setItem("language", local);
      vi.resetModules();

      const fresh = await import("@/lib/i18n");

      expect(fresh.getLanguage()).toBe(starts);
      expect(document.documentElement.lang).toBe(starts);
    },
  );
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
