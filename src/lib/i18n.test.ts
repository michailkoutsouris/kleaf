import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";

import { formatNumber } from "@/lib/formats";
import { LANGUAGE_CODES, setLanguage, t, type Language } from "@/lib/i18n";
import { currentLanguage, subscribePreference } from "@/lib/preferences";
import { interpolate } from "@/shared/i18n-core";
import { preferenceKey } from "@/shared/preferences";

import { translationTable } from "./translations";

const OTHER_LANGUAGES = LANGUAGE_CODES.filter((language) => language !== "en");
const english = translationTable.en;

afterEach(() => {
  localStorage.clear();
});

describe("t", () => {
  it.each(LANGUAGE_CODES)("falls back to the key itself in %s", (language) => {
    setLanguage(language);
    expect(t("A key nobody has translated")).toBe("A key nobody has translated");
  });

  it("fills each {{name}} slot, in the interface language or the one asked for", () => {
    expect(t("{{count}} items need attention", { count: 4 })).toBe("4 items need attention");
    expect(t("{{count}} items need attention", { count: 4 }, "el")).toBe("4 εγγραφές χρειάζονται προσοχή");
    expect(interpolate("{{name}} made {{count}} changes", { name: "Claude", count: 2 })).toBe("Claude made 2 changes");
    // A slot with no value stays visible rather than vanishing.
    expect(interpolate("Step {{step}} of {{total}}", { step: 1 })).toBe("Step 1 of {{total}}");
  });

  // Each language's own plural rule picks the form; the count is written once, in the format locale.
  it("picks the plural form a numeric count needs", () => {
    expect(t("{{count}} items", { count: 1 }, "en")).toBe("1 item");
    expect(t("{{count}} items", { count: 0 }, "en")).toBe("0 items");
    expect(t("{{count}} items", { count: 1 }, "el")).toBe("1 είδος");
    expect(t("{{count}} items", { count: 2 }, "el")).toBe("2 είδη");
    // French reads 0 as singular.
    expect(t("{{count}} items", { count: 0 }, "fr")).toBe("0 article");
    expect(t("{{name}} made {{count}} changes", { name: "Claude", count: 1 }, "en")).toBe("Claude made a change");
    expect(t("{{count}} items", { count: 1200 }, "en")).toBe(`${formatNumber(1200)} items`);
    // A count already written as text keeps the key's own form.
    expect(t("{{count}} items", { count: "1" }, "en")).toBe("1 items");
  });
});

describe("language switching", () => {
  it("applies, remembers and announces the chosen language", () => {
    const onChange = vi.fn();
    const unsubscribe = subscribePreference("language", onChange);

    setLanguage("el");
    unsubscribe();

    expect(currentLanguage()).toBe("el");
    expect(localStorage.getItem(preferenceKey("language"))).toBe(JSON.stringify("el"));
    expect(document.documentElement.lang).toBe("el");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  // The computer's preferred languages (navigator.languages) apply only until
  // a language is chosen; a computer language that doesn't ship falls back to
  // English, never Greek.
  it.each([
    { chosen: "de", os: ["el-GR"], starts: "de" },
    { chosen: "it", os: ["en-US"], starts: "it" },
    { chosen: null, os: ["el-GR"], starts: "el" },
    { chosen: null, os: ["en-US"], starts: "en" },
    { chosen: null, os: ["de-AT"], starts: "de" },
    { chosen: null, os: ["fr-CA"], starts: "fr" },
    { chosen: null, os: ["es-MX"], starts: "es" },
    { chosen: null, os: ["it-CH"], starts: "it" },
    { chosen: null, os: ["pt-BR", "es-ES"], starts: "es" },
    { chosen: null, os: ["pt-BR"], starts: "en" },
    { chosen: "xx", os: ["pt-BR"], starts: "en" },
    { chosen: null, os: [], starts: "en" },
  ])("starts in $starts with chosen=$chosen and computer=$os", async ({ chosen, os, starts }) => {
    if (chosen) localStorage.setItem(preferenceKey("language"), JSON.stringify(chosen));
    vi.spyOn(navigator, "languages", "get").mockReturnValue(os);
    vi.resetModules();

    await import("@/lib/i18n");
    const fresh = await import("@/lib/preferences");

    expect(fresh.currentLanguage()).toBe(starts);
    expect(document.documentElement.lang).toBe(starts);
  });
});

describe("translation files", () => {
  // Every shipped language translates every English key, and nothing else.
  it.each(OTHER_LANGUAGES)("keep %s in step with English", (language) => {
    const keys = new Set(Object.keys(translationTable[language]));
    expect({
      missing: Object.keys(english).filter((key) => !keys.has(key)),
      extra: [...keys].filter((key) => !(key in english)),
    }).toEqual({ missing: [], extra: [] });
  });

  const slotsOf = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort().join(" ");

  it.each(OTHER_LANGUAGES)("keep every English {{slot}} in %s", (language) => {
    const table = translationTable[language];
    expect(Object.keys(english).filter((key) => key in table && slotsOf(table[key]) !== slotsOf(english[key]))).toEqual([]);
  });

  // A plural form ("<key>|one") belongs to a key that exists.
  it("file each plural form under an existing key", () => {
    expect(Object.keys(english).filter((key) => /\|\w+$/.test(key) && !(key.replace(/\|\w+$/, "") in english))).toEqual([]);
  });

  it("use only {{name}} slots", () => {
    expect(Object.keys(english).filter((key) => /(?<!\{)\{\w+\}(?!\})/.test(key))).toEqual([]);
  });

  // English is the source text: its file only says which keys exist, and the
  // English plural forms ("<key>|one").
  it("give each English key its own text", () => {
    expect(Object.entries(english).filter(([key, text]) => key !== text && !/\|\w+$/.test(key))).toEqual([]);
  });

  // One key per term: two keys that differ only in case, a trailing period,
  // question mark, colon or ellipsis are the same words translated twice.
  it("hold no near-duplicate keys", () => {
    const groups = new Map<string, string[]>();
    for (const key of Object.keys(english)) {
      const plain = key.toLowerCase().replace(/(?:\.\.\.|…|[.:?])$/, "").trim();
      groups.set(plain, [...(groups.get(plain) ?? []), key]);
    }
    expect([...groups.values()].filter((keys) => keys.length > 1)).toEqual([]);
  });

  // Short English labels, buttons and headings are sentence case (AGENTS.md),
  // never Title Case ("Count stock", not "Count Stock"). Proper names, acronyms
  // and compound module titles ("Products & Services", "Suppliers & Orders")
  // stay as they are.
  it("use sentence case for English keys", () => {
    const MODULE_TITLES = new Set(["Products & Services", "Suppliers & Orders", "GT-Line, RS, …", "Total (Z)", "Expected an HH:MM time"]);
    const PROPER = new Set([
      "ID", "IDs", "SKU", "SKUs", "VAT", "PDF", "CSV", "ICS", "IBAN", "BIC", "SWIFT", "VIN", "URL", "MCP", "API",
      "AI", "JSON", "UTC", "RF", "EU", "US", "UK", "OK", "VIP", "CRM", "NACE", "ISO", "HTML", "HTTP", "HTTPS",
      "OS", "QR", "PIN", "GST", "PST", "HST", "QST", "AADE", "GEMI", "kW", "cc",
      "macOS", "Windows", "Linux", "Apple", "Google", "Microsoft", "Store", "GitHub", "Releases",
      "SQLCipher", "Excel", "Airbnb", "Booking.com", "Expedia", "Vrbo", "TripAdvisor",
      "Claude", "Desktop", "Codex", "Cursor", "VS", "Code", "ChatGPT", "OpenAI", "Anthropic", "SKILL.md",
      "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
      "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
      "English", "Greek", "German", "French", "Spanish", "Italian",
      "Greece", "Germany", "Austria", "Switzerland", "France", "Spain", "Italy", "British",
      "Europe", "Athens", "I", "I'm", "I've", "I'll", "Ctrl", "Cmd", "Alt", "Shift", "Esc", "Enter", "Tab",
    ]);
    const offending: string[] = [];
    for (const key of Object.keys(english)) {
      if (key.includes("|") || MODULE_TITLES.has(key) || (key.startsWith("Section ") && key.includes(" — "))) continue;
      // Full sentences may cite page or control labels ("Settings", "History", "Restart to update").
      if (key.split(/\s+/).length > 6 || key.endsWith(".")) continue;
      const clean = key.replace(/\{\{[^}]+\}\}/g, "").replace(/^e\.g\.,?\s+\S+/, "eg");
      for (const clause of clean.split(/(?:[.!?]\s+|—\s+|–\s+|:\s+|·\s+|>\s+)/)) {
        const words = clause.match(/[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9'.-]*/g) ?? [];
        const bad = words.slice(1).filter((word) => {
          const core = word.replace(/^['.-]+|['.-]+$/g, "");
          if (!core || core.length === 1) return false;
          if (/^[A-Z]{2,}s?$/.test(core) || PROPER.has(core)) return false;
          return /^[A-Z]/.test(core);
        });
        if (bad.length > 0) {
          offending.push(`${key} (${bad.join(", ")})`);
          break;
        }
      }
    }
    expect(offending).toEqual([]);
  });

  // Brand names, URLs and enum codes read the same in every language, so they
  // are no keys; an ellipsis is the one character "…".
  it("hold no untranslatable keys or three-dot ellipses", () => {
    expect(Object.keys(english).filter((key) => key.includes("...") || /^https?:|^[a-z]+_[a-z_]+$/.test(key))).toEqual([]);
  });

  // "warning(s)" reads badly in every language; a counted text gets plural forms (see t).
  it("hold no (s) plurals", () => {
    expect(Object.keys(english).filter((key) => key.includes("(s)"))).toEqual([]);
  });
});

// Every key a t() call names exists, and every key is shown somewhere: as a
// t() argument, or as a string in a label map, list or message the code passes
// on to t(). Comments, types, comparisons, imports and class names don't count.
// And no useMemo keeps translated text past a language switch, and no t() result is patched with .replace().
describe("translation keys", () => {
  const sources = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "src", "desktop", "service/src"], { encoding: "utf8" })
    .split("\0")
    .filter((path) => /\.tsx?$/.test(path) && !/^src\/lib\/translations\/|\.(test|spec)\.tsx?$|^desktop\/e2e\/|\.d\.ts$/.test(path));

  const isT = (node: ts.Node) => ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "t";
  const isText = (node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
    ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
  // Where a string is code, not text a person reads.
  const notText = (node: ts.Node): boolean => {
    const parent = node.parent;
    return (
      ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent) ||
      ts.isLiteralTypeNode(parent) || ts.isCaseClause(parent) || ts.isElementAccessExpression(parent) ||
      (ts.isBinaryExpression(parent) && /^(?:===|!==|==|!=|in)$/.test(parent.operatorToken.getText())) ||
      (ts.isJsxAttribute(parent) && /^(?:className|id|key|type|variant|size|tone|side|align|role|value|name|autoComplete|inputMode|data-[\w-]+)$/.test(parent.name.getText())) ||
      (ts.isPropertyAssignment(parent) && parent.name === node)
    );
  };

  // The parts of a key expression that can be the key: a condition's branches, either side of ?? and ||.
  const keyBranch = (node: ts.Node, child: ts.Node) =>
    ts.isParenthesizedExpression(node) ||
    (ts.isConditionalExpression(node) && child !== node.condition) ||
    (ts.isBinaryExpression(node) && /^(?:\?\?|\|\|)$/.test(node.operatorToken.getText()) && !(ts.isStringLiteral(child) && child.text === ""));

  const called = new Map<string, string>();
  const shown = new Set<string>();
  const frozen: string[] = [];
  const replaced: string[] = [];
  for (const path of sources) {
    const text = readFileSync(path, "utf8");
    const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const languageNames = new Set([...text.matchAll(/const (\w+) = useLanguage\(\);/g)].map(([, name]) => name));
    const callsT = (node: ts.Node): boolean => isT(node) || Boolean(ts.forEachChild(node, (child) => callsT(child) || undefined));
    const visit = (node: ts.Node, inT: boolean) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "useMemo") {
        const [compute, deps] = node.arguments;
        if (compute && deps && ts.isArrayLiteralExpression(deps) && callsT(compute) && !deps.elements.some((dep) => languageNames.has(dep.getText()))) {
          frozen.push(`${path}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
      }
      if (isText(node)) {
        if (inT) called.set(node.text, `${path}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        if (inT || !notText(node)) shown.add(node.text);
      }
      // A t() call's key is its first argument, including each branch of a condition there.
      if (isT(node)) {
        if (ts.isPropertyAccessExpression(node.parent) && node.parent.name.text === "replace") {
          replaced.push(`${path}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
        const [key, ...rest] = (node as ts.CallExpression).arguments;
        if (key) visit(key, !ts.isCallExpression(key) || isT(key));
        for (const argument of rest) visit(argument, false);
        return;
      }
      ts.forEachChild(node, (child) => visit(child, inT && keyBranch(node, child)));
    };
    visit(file, false);
  }

  it("named by a t() call are all in the English file", () => {
    expect([...called].filter(([key]) => !(key in english)).map(([key, where]) => `${where} ${key}`)).toEqual([]);
  });

  // A memo holding translated text would keep the old language's words after a switch.
  it("are never frozen in a useMemo that ignores the interface language", () => {
    expect(frozen).toEqual([]);
  });

  // Values go in as t(key, params); patching the text afterwards misses a language that moved the slot.
  it("are never patched with .replace() after t()", () => {
    expect(replaced).toEqual([]);
  });

  // The window shows a service refusal by translating its message (src/lib/errors.ts), so
  // every message is a fixed English key whose values go in `params`: an inline value would
  // make a sentence no key can match. Codes only an agent or a programming error meets, and
  // the agent tools' own refusals (service/src/local/agent-*.ts), are worded for that reader
  // and never reach the window.
  it("cover every message the service refuses with, as a fixed template", () => {
    const NOT_FOR_THE_WINDOW = new Set([
      "RPC_NOT_FOUND", "MUTATION_IDENTITY_REQUIRED", "MUTATION_WITHOUT_RECEIPT", "INVALID_CHANGE_SOURCE", "READ_CANNOT_WRITE",
      "AGENT_NOT_ALLOWED", "AGENT_GRANT_REFUSED", "RATE_LIMITED", "TOOL_NOT_FOUND",
    ]);
    const problems: string[] = [];
    for (const path of sources.filter((source) => source.startsWith("service/src/") && !source.startsWith("service/src/local/agent-"))) {
      const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
      const where = (node: ts.Node) => `${path}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
      const constants = new Map<string, ts.Expression>();
      const collect = (node: ts.Node) => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) constants.set(node.name.text, node.initializer);
        ts.forEachChild(node, collect);
      };
      collect(file);
      const check = (message: ts.Expression | undefined): void => {
        if (!message) return;
        if (isText(message)) {
          if (!(message.text in english)) problems.push(`${where(message)} not a key: ${message.text}`);
        } else if (ts.isTemplateExpression(message)) {
          problems.push(`${where(message)} values written into the text: ${message.getText()}`);
        } else if (ts.isConditionalExpression(message)) {
          check(message.whenTrue);
          check(message.whenFalse);
        } else if (ts.isParenthesizedExpression(message)) {
          check(message.expression);
        } else if (ts.isIdentifier(message) && constants.has(message.text)) {
          check(constants.get(message.text));
        }
      };
      const visit = (node: ts.Node) => {
        if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
          const [first, second] = node.arguments ?? [];
          if (node.expression.text === "HttpError" || node.expression.text === "FieldError") check(second);
          if (node.expression.text === "RpcError" && first && ts.isObjectLiteralExpression(first)) {
            const value = (name: string) =>
              first.properties.find((property): property is ts.PropertyAssignment => ts.isPropertyAssignment(property) && property.name.getText() === name)
                ?.initializer;
            const code = value("code");
            if (!(code && isText(code) && NOT_FOR_THE_WINDOW.has(code.text))) check(value("message"));
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
    }
    expect(problems).toEqual([]);
  });

  it("are all used by the code", () => {
    expect(Object.keys(english).filter((key) => !shown.has(key.replace(/\|\w+$/, "")))).toEqual([]);
  });
});

// Wording a native-speaker review (#51) would catch first, pinned so it stays
// fixed. Patterns match whole words, Greek included, in translated text only.
const words = (...forms: string[]) => new RegExp(`(?<!\\p{L})(?:${forms.join("|")})(?!\\p{L})`, "u");
const matching = (language: Language, keys: RegExp, pattern: RegExp, wanted: boolean) =>
  Object.entries(translationTable[language])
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
  it.each(OTHER_LANGUAGES)("keeps neighbouring labels apart in %s", (lang) => {
    const table = translationTable[lang];
    const pairs = [["Reverse", "Cancel"], ["Asking price", "Sold price"]];
    expect(pairs.filter(([a, b]) => table[a] === table[b])).toEqual([]);
  });

  // One concept, one word: a field label and its messages use the same term.
  const TERMS: [Language, RegExp, RegExp, boolean][] = [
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
