import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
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
import { translationTable } from "./translations";
import { en } from "./translations/en";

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

// Translators keep every key in step in six files, so a key no code can show
// (left behind by a removed feature) goes with that feature. A key is in use
// when its text appears as a string literal in the app, the local service, the
// desktop shell or the preset data; keys the code builds go in BUILT_KEYS.
const BUILT_KEYS = new Set(["Quarter 1", "Quarter 2", "Quarter 3", "Quarter 4"]); // t(`Quarter ${quarter}`)

describe("translation keys", () => {
  it("are all used by the code", () => {
    const sources = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "src", "desktop", "worker/src", "data", "public", "index.html"], { encoding: "utf8" })
      .split("\0")
      .filter((path) => existsSync(path) && /\.(tsx?|m?js|html|json)$/.test(path) && !/^src\/lib\/(translations\/|i18n\.before-split\.json)|\.(test|spec)\.tsx?$|^desktop\/e2e\//.test(path));
    const literals = new Set<string>();
    for (const path of sources) {
      const text = readFileSync(path, "utf8");
      for (const [, double] of text.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
        try {
          literals.add(JSON.parse(`"${double}"`));
        } catch {
          // Not a string literal (a regex or a stray quote): nothing to match.
        }
      }
      for (const [, single] of text.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) literals.add(single.replace(/\\(['\\])/g, "$1"));
      for (const [, template] of text.matchAll(/`([^`$]*)`/g)) literals.add(template);
    }

    const unused = Object.keys(en).filter((key) => !BUILT_KEYS.has(key) && !literals.has(key));
    expect(unused).toEqual([]);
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

// Wording a native-speaker review (#51) would catch first, pinned so it stays
// fixed. Patterns match whole words, Greek included, in translated text only.
const words = (...forms: string[]) => new RegExp(`(?<!\\p{L})(?:${forms.join("|")})(?!\\p{L})`, "u");
const matching = (lang: Exclude<keyof typeof translationTable, "en">, keys: RegExp, pattern: RegExp, wanted: boolean) =>
  Object.entries(translationTable[lang] as Record<string, string>)
    .filter(([key, text]) => keys.test(key) && pattern.test(text) !== wanted)
    .map(([key, text]) => `${key} => ${text}`);

describe("translation wording", () => {
  // Every language speaks to the user formally: Sie, vous, usted, Lei and the
  // Greek plural. These are the informal forms that slipped in before.
  const INFORMAL = {
    de: words("[Dd]u", "[Dd]ich", "[Dd]ir", "[Dd]ein\\p{L}*", "Gib", "Erstelle", "Schalte"),
    el: words("σου", "εσύ", "Δώσε", "Δημιούργησε", "Ενεργοποίησε", "εκτελείς", "δημιουργείς", "εμπιστεύεσαι", "ανακαλέσεις"),
    fr: words("[Tt]u", "[Tt]oi", "[Tt]on", "[Tt]es", "te"),
    es: words("[Tt]ú", "[Tt]u", "[Tt]us", "ti", "te", "[Tt]uy[oa]s?", "ejecutas", "creas", "confíes", "revoques", "emitiste",
      "Define aquí", "Usa el", "Gestiona la", "Da al", "Crea un", "Activa o", "Selecciona un"),
    it: words("[Tt]u", "[Tt]uo", "[Tt]ua", "[Tt]uoi", "[Tt]ue", "te", "ti", "[Pp]uoi", "hai", "esegui", "crei qui", "emetti",
      "revochi", "affidi", "Scegli (?:il|la|una|tu)", "Imposta qui", "Usa il", "Dai all", "Gestisci (?!pagamento)", "Lascia vuoto",
      "Seleziona un paese", "Completa", "Disattivalo", "Emettilo", "Attiva o"),
  } as const;

  it.each(Object.keys(INFORMAL) as (keyof typeof INFORMAL)[])("addresses the user formally in %s", (lang) => {
    expect(matching(lang, /./, INFORMAL[lang], false)).toEqual([]);
  });

  // Labels shown side by side must not read the same.
  it.each(["el", "de", "fr", "es", "it"] as const)("keeps neighbouring labels apart in %s", (lang) => {
    const table = translationTable[lang] as Record<string, string>;
    const pairs = [["Reverse", "Cancel"], ["Asking Price", "Sold Price"]];
    expect(pairs.filter(([a, b]) => table[a] === table[b])).toEqual([]);
  });

  // One concept, one word: a field label and its messages use the same term.
  const TERMS: [Exclude<keyof typeof translationTable, "en">, RegExp, RegExp, boolean][] = [
    ["el", /topic/i, /[θΘ][έε]μ/, true],
    ["de", /topic/i, /Leistung/i, true],
    ["fr", /topic/i, /[Pp]restation/, true],
    ["es", /topic/i, /[Mm]otivo/, true],
    ["it", /topic/i, /[Pp]restazion/, true],
    ["el", /Products & Services/, /Προϊόντα & Υπηρεσίες/, true],
    ["de", /Products & Services/, /Produkte & Dienstleistungen/, true],
    ["fr", /Products & Services/, /Produits et services/, true],
    ["es", /Products & Services/, /Productos y Servicios/, true],
    ["it", /Products & Services/, /Prodotti e Servizi/, true],
    ["fr", /tax id/i, /[Nn](?:uméro|°) fiscal/, true],
    ["it", /tax id/i, /[Pp]artita IVA/, true],
    ["it", /\bbills?\b/i, /fattur[ae] (?:fornitore|di spesa)/i, false],
    ["el", /Bill of Materials/, /Λογαριασμ/, false],
  ];

  it.each(TERMS)("uses one term in %s for keys matching %s", (lang, keys, term, wanted) => {
    expect(matching(lang, keys, term, wanted)).toEqual([]);
  });
});
