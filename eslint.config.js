import { readFileSync } from "node:fs";

import js from "@eslint/js";
import { countries } from "country-data-list";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// One config for every TypeScript and JavaScript file: the window (src), the
// desktop shell, the local service and the tools. Each policy below names the
// files it holds; the groups at the end never overlap, so no rule depends on
// which block comes last.

// ---------------------------------------------------------------- policies

// Guardrails against re-coding shared styles inline. Each banned literal has a
// canonical home: AGENTS.md "Shared UI primitives".
const UI_STYLE_SELECTORS = [
  {
    selector: "Literal[value=/text-xs uppercase tracking-\\[0\\.08em\\] text-muted-foreground/]",
    message: 'Use the shared "kleaf-eyebrow" class (src/index.css) for uppercase micro-headings.',
  },
  {
    selector:
      "JSXOpeningElement[name.name='MetricTile'] > JSXAttribute[name.name='value'] JSXAttribute[name.name='className'][value.value=/font-mono|tabular-nums/]",
    message: "MetricTile sets its figure's type; pass the formatted value without a font-mono/tabular-nums wrapper.",
  },
  ...["Literal", "TemplateElement"].map((node) => ({
    selector: `${node}[value${node === "TemplateElement" ? ".raw" : ""}=/(^|[\\s:])font-mono(\\s|$)/]`,
    message:
      "A figure is <Figure> and a code (SKU, serial, plate, path) is <Code> (src/components/ui/figure.tsx); in a list table, DataTableCodeText / DataTableAmountText or TableCell numeric. Never a hand-typed font-mono.",
  })),
  {
    selector: "JSXOpeningElement[name.name='Input'] > JSXAttribute[name.name='type'][value.value='number']",
    message: "A number field is <NumberInput> (src/components/ui/input.tsx), which brings the steppers; <Input> is the plain text field.",
  },
  {
    selector: "JSXAttribute[name.name='maxLength'] > JSXExpressionContainer > Literal",
    message:
      "A field's length limit lives in its form's zod schema (src/lib/validation.ts, read with maxLengths(schema)), or in src/shared when the service schema holds the same bound; never a number on the input.",
  },
  {
    selector: "JSXOpeningElement[name.name='kbd']",
    message: "A key on screen is <Kbd> (src/components/ui/kbd.tsx).",
  },
  {
    // Enter presses the footer's type="submit" button (a direct child of the footer), so its primary button says which it is.
    selector:
      "JSXElement[openingElement.name.name='FormDialogFooter'] JSXOpeningElement[name.name='Button']:not(:has(JSXAttribute[name.name='variant'])):not(:has(JSXAttribute[name.name='type']))",
    message: 'Give a FormDialogFooter\'s primary button a type: "submit" when Enter should press it (its save), else "button".',
  },
];

// Tokens apply in the primitives too: no bare stacking layer, no hand-written
// status colour (AGENTS.md "Stacking" and "Tones").
const TOKEN_SELECTORS = [
  {
    selector: "Literal[value=/(^|[\\s:])z-\\[[0-9]{2,}\\]/]",
    message:
      "Use a stacking token (z-shell, z-titlebar, z-dialog, z-dialog-nav, z-popup, z-toast, z-tooltip; --z-* in src/index.css) instead of a bare z-[NN].",
  },
  {
    selector: "Literal[value=/hsl\\(var\\(--warning-foreground\\)\\)/]",
    message: "Warning text is text-warning-foreground (or TONE_TEXT.warning from src/components/ui/tone.ts).",
  },
  {
    selector: "Literal[value=/(^|[\\s:])text-\\[[0-9.]+rem\\]/]",
    message: "Use a type-scale token (text-micro, text-mini, text-xs, text-control, text-figure, text-sm, text-title; tailwind.config.ts) instead of a bare text-[N rem].",
  },
  {
    selector: "Literal[value=/(^|\\s)(max-)?(sm|md|lg):[a-z[-]/]",
    message: "No sm:/md:/lg: breakpoints: the window is never narrower than 1024px and tailwind only generates xl. Write the class bare.",
  },
];

// Every date, time, number, percentage and amount on screen goes through the
// one formats helper, which follows the computer's locale or the override in
// Settings, never the interface language.
const FORMATS_MESSAGE =
  "Format dates, times, numbers and amounts with src/lib/formats.ts (formatNumber, formatDate, formatMoney, weekStartsOn, countryName): it follows the computer's locale or the override in Settings.";
const FORMATS_SELECTORS = [
  "Literal[value=/^[a-z]{2,3}-[A-Z]{2}$/]",
  "NewExpression[callee.object.name='Intl'][callee.property.name=/Format$|^DisplayNames$/]",
  "CallExpression[callee.object.name='Intl'][callee.property.name=/Format$|^DisplayNames$/]",
  "CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/]",
].map((selector) => ({ selector, message: FORMATS_MESSAGE }));
// A date's shape is named once by its role (RECORD_DATE, TIME, DAY_HEADING, ... in lib/formats.ts),
// so the same kind of date reads the same on every page. The ui/ primitives (the day picker) word their own.
const DATE_PRESET_SELECTORS = [
  {
    selector: "CallExpression[callee.name='formatDate'] > ObjectExpression",
    message: "Pass formatDate a named preset from src/lib/formats.ts (RECORD_DATE, RECORD_DATE_TIME, TIME, DAY_HEADING, ...), or add one there.",
  },
];

// A failure is worded in one place (lib/errors.ts), never from error.message at the call site,
// and a label beside its value is worded by the language ({{label}}: {{value}}).
const WORDING_SELECTORS = [
  ...[
    "ConditionalExpression[test.operator='instanceof'][test.right.name='Error']",
    "LogicalExpression[left.operator='instanceof'][left.right.name='Error']",
  ].map((selector) => ({
    selector,
    message: "Word a failure with errorText / errorToast (src/lib/errors.ts); compare codes with codedError, never the message.",
  })),
  ...[
    "TemplateLiteral:has(> CallExpression[callee.name='t']) > TemplateElement[value.raw=/^:\\s/]",
    "JSXExpressionContainer:has(> CallExpression[callee.name='t']) + JSXText[value=/^:/]",
  ].map((selector) => ({
    selector,
    message: "Show a label and its value with labelValue (lib/i18n.ts) or <LabelValue> (ui/label-value.tsx): the language words the colon.",
  })),
];

// The business time zone decides what "today", a period and a business date are:
// dates come from businessToday / businessDate (src/lib/formats.ts) in the window and
// session.today / dateInTimeZone (src/shared/business-dates.ts) in the handlers.
const TIME_ZONE_SELECTORS = [
  ...["Literal[value=/Europe\\u002FAthens/]", "TemplateElement[value.raw=/Europe\\u002FAthens/]"].map((selector) => ({
    selector,
    message: "The business time zone comes from the business settings (useBusiness().timeZone, session.timeZone), never a literal.",
  })),
  ...[
    "CallExpression[callee.property.name=/^(slice|substring)$/][callee.object.callee.property.name='toISOString'][arguments.0.value=0][arguments.1.value=7]",
    "CallExpression[callee.property.name=/^(slice|substring)$/][callee.object.callee.property.name='toISOString'][arguments.0.value=0][arguments.1.value=10]",
    "CallExpression[callee.property.name='split'][callee.object.callee.property.name='toISOString'] > Literal[value='T']",
  ].map((selector) => ({
    selector,
    message: "A business date is the date in the business time zone (businessToday / businessDate, session.today / dateInTimeZone), never the UTC day of an ISO timestamp.",
  })),
];

// A country preset only seeds a business file's editable settings (data/country-presets.json):
// no code branches on a country code, so adding a country is adding data. The codes are each
// preset's key, its alpha-3 code (addresses store those) and its tax-ID prefix (Greece's EL).
const presets = JSON.parse(readFileSync(new URL("./data/country-presets.json", import.meta.url), "utf8")).presets;
const COUNTRY_CODES = [
  ...new Set(
    Object.entries(presets).flatMap(([key, preset]) => [
      key,
      countries.all.find((country) => country.alpha2 === key)?.alpha3,
      preset.taxId?.prefix,
    ]),
  ),
].filter(Boolean);
const CODE = `/^(${COUNTRY_CODES.join("|")})$/`;
const COUNTRY_BRANCH_SELECTORS = [
  `BinaryExpression[operator=/^[!=]==?$/] > Literal[value=${CODE}]`,
  `BinaryExpression[operator=/^[!=]==?$/] > TemplateLiteral[expressions.length=0] > TemplateElement[value.raw=${CODE}]`,
  `SwitchCase > Literal.test[value=${CODE}]`,
  `CallExpression[callee.property.name=/^(includes|indexOf)$/] > MemberExpression.callee > ArrayExpression.object > Literal[value=${CODE}]`,
  `CallExpression[callee.property.name=/^(includes|startsWith|endsWith)$/] > Literal[value=${CODE}]`,
].map((selector) => ({
  selector,
  message: "Behaviour follows the business file's settings, never a country code: put what differs by country in data/country-presets.json.",
}));

// Imports every window file is held to.
const SILEO_IMPORT = {
  name: "sileo",
  message: "Toasts go through toast() (lib/toast.ts); only the viewport, ui/toaster.tsx, draws them with Sileo.",
};
const RESTRICTED_PATHS = [
  {
    name: "@/components/ui/dialog",
    importNames: ["Dialog", "DialogTrigger", "DialogContent", "DialogHeader"],
    message:
      "App dialogs go through FormDialogShell/FormDialogFooter (ui/form-dialog-shell.tsx), or ConfirmDialog for a confirm: the shell owns open/onClose, the size, the keyboard and the footer.",
  },
  {
    name: "@tanstack/react-table",
    importNames: [
      "useReactTable",
      "getCoreRowModel",
      "getSortedRowModel",
      "getFilteredRowModel",
      "getPaginationRowModel",
      "getFacetedRowModel",
      "getFacetedUniqueValues",
      "getFacetedMinMaxValues",
      "getExpandedRowModel",
    ],
    message:
      "List tables are built with useDataTable (ui/data-table/use-data-table.tsx): it owns the row models, the page size and the pinned actions column.",
  },
  {
    name: "@/components/ui/dialog-sidecar",
    importNames: ["DialogSidecarHost"],
    message: "Pass quick-add actions to FormDialogShell's `quickAdd`; it hosts the sidecar itself.",
  },
  SILEO_IMPORT,
  {
    name: "@/components/ui/skeleton",
    importNames: ["Skeleton"],
    message:
      "A loading block is a skeleton primitive: LinesSkeleton, TableSkeleton, PageSkeleton, DetailSkeleton (ui/skeleton.tsx) or ChartSkeleton (ui/chart.tsx); add a shape there if one is missing.",
  },
  {
    name: "@react-pdf/renderer",
    importNames: ["Font", "Text"],
    message: "A PDF's font and text have one home, components/documents/pdf-fonts.ts: import DOCUMENT_FONT and Text from there.",
  },
];
const PHOSPHOR_IMPORTS = {
  group: ["@phosphor-icons/react", "@phosphor-icons/react/*"],
  message: "Import icons from @/components/ui/phosphor-icons by their Phosphor name (FooIcon); add a glyph there if it is missing.",
};
// Features import shared code, never the other way round (AGENTS.md "Feature folders").
const NO_FEATURE_IMPORTS = {
  group: ["@/features/*", "**/features/*"],
  message:
    "Shared code never imports a feature: move the piece into the feature that owns it, or let the feature pass it in. Only the shell (App, Layout) mounts features.",
};
// A feature's own files import each other by ./file; another feature's by @/features/<id>/<file>.
// ../../../ leaves src (skills/, data/): that stays relative.
const FEATURE_RELATIVE_IMPORTS = {
  regex: "^\\.\\./(\\.\\./)?[^.]",
  message: "Import a file of this feature by ./file, and another feature's file by @/features/<id>/<file>.",
};
// A page (every *Page.tsx) is mounted by the shell only: a feature reuses another's file, never its page.
const FEATURE_PAGE_IMPORTS = {
  group: ["@/features/*/*Page", "@/features/*/*Page.tsx"],
  message: "Never import another feature's page: move the piece you need into its own file in that feature and import that.",
};
// src/shared is the code the window and the local service share: plain TypeScript, no window code.
const SHARED_IMPORTS = {
  group: ["@/*", "react", "react-dom", "react/*"],
  message: "src/shared runs in the local service too: import other src/shared modules by relative path, never window code.",
};

// ---------------------------------------------------------------- file groups

const TESTS = ["**/*.test.{ts,tsx}", "desktop/e2e/**"];
const UI = ["src/components/ui/**/*.{ts,tsx}", "src/components/CommandPalette.tsx"];
const SHARED = ["src/shared/**/*.ts"];
// The rest of the window outside the feature folders and the shell.
const SHARED_WINDOW = ["src/components/**/*.{ts,tsx}", "src/lib/**/*.{ts,tsx}", "src/hooks/**/*.{ts,tsx}", "src/context/**/*.{ts,tsx}"];
// The one place PDF fonts are registered (and the test helper that points them at disk), and the icon barrel.
const IMPORT_HOMES = ["src/components/documents/pdf-fonts.ts", "src/test/pdf-fonts.ts", "src/components/ui/phosphor-icons.ts"];

const syntax = (...selectors) => ({ "no-restricted-syntax": ["error", ...selectors.flat()] });
const imports = (paths, patterns) => ({ "no-restricted-imports": ["error", { paths, patterns }] });

export default tseslint.config(
  { ignores: ["dist", "desktop/build", "service/build", "test-results"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx,js,mjs}"],
    languageOptions: { ecmaVersion: 2022, globals: globals.node },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      // The TypeScript convention: a leading underscore marks a binding left unused on purpose.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // useDisplayMemo (lib/formats.ts) adds the language and format locale itself; its own deps are checked like an effect's.
      "react-hooks/exhaustive-deps": ["error", { additionalHooks: "useDisplayMemo" }],
    },
  },

  // no-restricted-syntax: one block per group of files, the groups disjoint.
  {
    // Pages, dialogs and shared window code.
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...UI, ...SHARED, "src/lib/formats.ts", ...TESTS],
    rules: syntax(UI_STYLE_SELECTORS, TOKEN_SELECTORS, FORMATS_SELECTORS, DATE_PRESET_SELECTORS, WORDING_SELECTORS, TIME_ZONE_SELECTORS, COUNTRY_BRANCH_SELECTORS),
  },
  {
    // The primitives are the homes of the shared styles, but format and word like the rest.
    files: UI,
    ignores: TESTS,
    rules: syntax(TOKEN_SELECTORS, FORMATS_SELECTORS, WORDING_SELECTORS, TIME_ZONE_SELECTORS, COUNTRY_BRANCH_SELECTORS),
  },
  {
    // src/shared works out dates and names in a zone or language it is given (the service runs it too);
    // what the screen shows still goes through lib/formats.ts, which is the formatters' home.
    files: [...SHARED, "src/lib/formats.ts"],
    ignores: TESTS,
    rules: syntax(UI_STYLE_SELECTORS, TOKEN_SELECTORS, TIME_ZONE_SELECTORS, COUNTRY_BRANCH_SELECTORS),
  },
  {
    files: ["src/**/*.test.{ts,tsx}"],
    ignores: UI,
    rules: syntax(UI_STYLE_SELECTORS, TOKEN_SELECTORS),
  },
  {
    files: UI.map((glob) => glob.replace(/\.\{ts,tsx\}$|\.tsx$/, ".test.{ts,tsx}")),
    rules: syntax(TOKEN_SELECTORS),
  },
  {
    // The sample business is made-up records of one fixed business: its zone is part of the sample.
    files: ["service/src/**/*.ts"],
    ignores: [...TESTS, "service/src/local/sample-business.ts"],
    rules: syntax(TIME_ZONE_SELECTORS, COUNTRY_BRANCH_SELECTORS),
  },
  {
    files: ["service/src/local/sample-business.ts"],
    rules: syntax(COUNTRY_BRANCH_SELECTORS),
  },
  {
    files: ["desktop/**/*.{ts,mjs}"],
    ignores: TESTS,
    rules: syntax(COUNTRY_BRANCH_SELECTORS),
  },

  // no-restricted-imports: the same, one block per disjoint group.
  {
    files: ["src/features/**/*.{ts,tsx}"],
    rules: imports(RESTRICTED_PATHS, [PHOSPHOR_IMPORTS, FEATURE_RELATIVE_IMPORTS, FEATURE_PAGE_IMPORTS]),
  },
  {
    // Shared window code stays independent of the features; only the shell (App, Layout) mounts them.
    files: SHARED_WINDOW,
    ignores: [...UI, ...IMPORT_HOMES, "src/**/*.test.{ts,tsx}", "src/components/Layout.tsx"],
    rules: imports(RESTRICTED_PATHS, [PHOSPHOR_IMPORTS, NO_FEATURE_IMPORTS]),
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/features/**", ...SHARED_WINDOW, ...SHARED, ...IMPORT_HOMES],
    rules: imports(RESTRICTED_PATHS, [PHOSPHOR_IMPORTS]),
  },
  {
    // Tests of shared window code may reach into a feature; the rest of the window's rules hold.
    files: SHARED_WINDOW.map((glob) => glob.replace(/\.\{ts,tsx\}$/, ".test.{ts,tsx}")).concat("src/components/Layout.tsx"),
    ignores: UI,
    rules: imports(RESTRICTED_PATHS, [PHOSPHOR_IMPORTS]),
  },
  {
    // ui/ may use the raw dialog and table parts the rest may not, but not Sileo: only the toast viewport knows it.
    files: UI,
    ignores: [...IMPORT_HOMES, "src/components/ui/toaster.tsx"],
    rules: imports([SILEO_IMPORT], [NO_FEATURE_IMPORTS]),
  },
  {
    files: ["src/components/ui/toaster.tsx"],
    rules: imports([], [NO_FEATURE_IMPORTS]),
  },
  {
    files: SHARED,
    ignores: TESTS,
    rules: imports([], [SHARED_IMPORTS]),
  },
  {
    files: ["src/shared/**/*.test.ts"],
    rules: imports(RESTRICTED_PATHS, [PHOSPHOR_IMPORTS]),
  },
);
