import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

// Guardrails against re-coding shared styles inline. Each banned literal has a
// canonical home — see AGENTS.md "Shared UI primitives".
const UI_STYLE_SELECTORS = [
  {
    selector:
      'Literal[value=/text-\\[0\\.78rem\\] font-medium leading-\\[1\\.3\\]/]',
    message:
      "Dialog field-label style is built into <FieldLabel> (src/components/ui/field.tsx). Use a bare <FieldLabel> instead of re-typing the class string.",
  },
  {
    selector:
      'Literal[value=/grid gap-4 md:grid-cols-2 xl:grid-cols-4/]',
    message:
      'Use the shared "kleaf-metric-grid" class (src/index.css) for metric-tile grids.',
  },
  {
    selector:
      'Literal[value=/text-xs uppercase tracking-\\[0\\.08em\\] text-muted-foreground/]',
    message:
      'Use the shared "kleaf-eyebrow" class (src/index.css) for uppercase micro-headings.',
  },
  {
    selector:
      "JSXOpeningElement[name.name='MetricTile'] > JSXAttribute[name.name='value'] JSXAttribute[name.name='className'][value.value=/font-mono|tabular-nums/]",
    message: "MetricTile sets its figure's type; pass the formatted value without a font-mono/tabular-nums wrapper.",
  },
  {
    selector: "JSXOpeningElement[name.name='Input'] > JSXAttribute[name.name='type'][value.value='number']",
    message: "A number field is <NumberInput> (src/components/ui/input.tsx), which brings the steppers; <Input> is the plain text field.",
  },
  {
    selector: "JSXAttribute[name.name='maxLength'] > JSXExpressionContainer > Literal",
    message:
      "A field's length limit lives in its form's zod schema (src/lib/validation.ts, read with maxLengths(schema)), or in src/shared when the service schema holds the same bound; never a number on the input.",
  },
];

// Tokens apply in the primitives too: no bare stacking layer, no hand-written
// status colour (see AGENTS.md "Stacking" and "Tones").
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

// Every date, time, number, percentage and amount in the UI goes through the
// one formats helper, which follows the computer's locale or the override in
// Settings, never the interface language.
// Banned everywhere but the toast viewport, ui/ included (see the block below).
const SILEO_IMPORT = {
  name: "sileo",
  message: "Toasts go through toast() (lib/toast.ts); only the viewport, ui/toaster.tsx, draws them with Sileo.",
};

const FORMATS_MESSAGE =
  "Format dates, times, numbers and amounts with src/lib/formats.ts (formatNumber, formatDate, formatMoney, weekStartsOn, countryName): it follows the computer's locale or the override in Settings.";
const FORMATS_SELECTORS = [
  "Literal[value=/^[a-z]{2,3}-[A-Z]{2}$/]",
  "NewExpression[callee.object.name='Intl'][callee.property.name=/Format$|^DisplayNames$/]",
  "CallExpression[callee.object.name='Intl'][callee.property.name=/Format$|^DisplayNames$/]",
  "CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/]",
  "ImportDeclaration[source.value=/^date-fns\\u002Flocale/]",
  "ImportDeclaration[source.value='date-fns'] > ImportSpecifier[imported.name=/^(format|formatDistance|formatDistanceStrict|formatDistanceToNow|formatDistanceToNowStrict|formatRelative|formatDuration|intlFormat|intlFormatDistance|lightFormat)$/]",
].map((selector) => ({ selector, message: FORMATS_MESSAGE }));

// A failure is worded in one place (lib/errors.ts), never from error.message at the call site.
const ERROR_SELECTORS = [
  "ConditionalExpression[test.operator='instanceof'][test.right.name='Error']",
  "LogicalExpression[left.operator='instanceof'][left.right.name='Error']",
].map((selector) => ({
  selector,
  message: "Word a failure with errorText / errorToast (src/lib/errors.ts); compare codes with codedError, never the message.",
}));

// A label beside its value is worded by the language ({{label}}: {{value}}), never glued with a colon in code.
const WORDING_SELECTORS = [
  ...ERROR_SELECTORS,
  ...[
    "TemplateLiteral:has(> CallExpression[callee.name='t']) > TemplateElement[value.raw=/^:\\s/]",
    "JSXExpressionContainer:has(> CallExpression[callee.name='t']) + JSXText[value=/^:/]",
  ].map((selector) => ({
    selector,
    message: "Show a label and its value with labelValue (lib/i18n.ts) or <LabelValue> (ui/label-value.tsx): the language words the colon.",
  })),
];

// Imports every window file is held to; the blocks below that set no-restricted-imports again repeat them.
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
    name: "@react-pdf/renderer",
    importNames: ["Font"],
    message:
      "Fonts for PDFs are registered once in components/documents/pdf-fonts.ts; import DOCUMENT_FONT from there.",
  },
];

const RESTRICTED_PATTERNS = [
  {
    group: ["@phosphor-icons/react", "@phosphor-icons/react/*"],
    message:
      "Import icons from @/components/ui/phosphor-icons by their Phosphor name (FooIcon); add a glyph there if it is missing.",
  },
];

// Features import shared code, never the other way round (AGENTS.md "Feature folders").
const NO_FEATURE_IMPORTS = {
  group: ["@/features/*", "**/features/*"],
  message:
    "Shared code never imports a feature: move the piece into the feature that owns it, or let the feature pass it in. Only the shell (App, Layout, SidebarUserPopup) mounts features.",
};

export default tseslint.config(
  {
    ignores: [
      "dist",
      "desktop/build",
      "test-results",
      // service/ (the local service and its handlers) is a separate workspace with its own tsconfig and typecheck.
      "service",
    ],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": "off",
      "react-hooks/exhaustive-deps": "off",
      "react-refresh/only-export-components": "off",
      "no-restricted-imports": ["error", { paths: RESTRICTED_PATHS, patterns: RESTRICTED_PATTERNS }],
      "no-restricted-syntax": ["error", ...UI_STYLE_SELECTORS, ...TOKEN_SELECTORS],
    },
  },
  {
    // Shared window code (everything outside src/features but the shell) stays independent of the features.
    files: ["src/components/**/*.{ts,tsx}", "src/lib/**/*.{ts,tsx}", "src/hooks/**/*.{ts,tsx}", "src/context/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}", "src/components/Layout.tsx", "src/components/SidebarUserPopup.tsx"],
    rules: {
      "no-restricted-imports": ["error", { paths: RESTRICTED_PATHS, patterns: [...RESTRICTED_PATTERNS, NO_FEATURE_IMPORTS] }],
    },
  },
  {
    // A feature's own files import each other by ./file; another feature's by @/features/<id>/<file>.
    files: ["src/features/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: RESTRICTED_PATHS,
          patterns: [
            ...RESTRICTED_PATTERNS,
            {
              // ../../../ leaves src (skills/, data/): that stays relative.
              regex: "^\\.\\./(\\.\\./)?[^.]",
              message: "Import a file of this feature by ./file, and another feature's file by @/features/<id>/<file>.",
            },
          ],
        },
      ],
    },
  },
  {
    // ui/ primitives are the canonical homes of shared styles — the literals
    // are allowed to exist here (and only here). CommandPalette is a special
    // cmdk surface that legitimately builds on the raw dialog parts.
    files: ["src/components/ui/**/*.tsx", "src/components/CommandPalette.tsx"],
    rules: {
      "no-restricted-syntax": ["error", ...TOKEN_SELECTORS],
      "no-restricted-imports": ["error", { patterns: [NO_FEATURE_IMPORTS] }],
    },
  },
  {
    // ui/ may use the raw parts banned above, but not Sileo: only the toast viewport knows it.
    files: ["src/components/ui/**/*.tsx", "src/components/CommandPalette.tsx"],
    ignores: ["src/components/ui/toaster.tsx"],
    rules: { "no-restricted-imports": ["error", { paths: [SILEO_IMPORT], patterns: [NO_FEATURE_IMPORTS] }] },
  },
  {
    // The one place PDF fonts are registered (and the test helper that points them at disk).
    files: ["src/components/documents/pdf-fonts.ts", "src/test/pdf-fonts.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    // The icon barrel is the one file that imports Phosphor's modules.
    files: ["src/components/ui/phosphor-icons.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    // src/shared works out date keys and names in a zone or language it is given (the service runs it too);
    // what the screen shows still goes through lib/formats.ts.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/formats.ts", "src/shared/**", "src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": ["error", ...UI_STYLE_SELECTORS, ...TOKEN_SELECTORS, ...FORMATS_SELECTORS, ...WORDING_SELECTORS],
    },
  },
  {
    // The primitives keep their style literals but format through the helper too.
    files: ["src/components/ui/**/*.tsx", "src/components/CommandPalette.tsx"],
    ignores: ["src/**/*.test.{ts,tsx}"],
    rules: { "no-restricted-syntax": ["error", ...TOKEN_SELECTORS, ...FORMATS_SELECTORS, ...WORDING_SELECTORS] },
  },
  {
    // src/shared is the code the window and the local service share: plain TypeScript, no window code.
    files: ["src/shared/**/*.ts"],
    ignores: ["src/shared/**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/*", "react", "react-dom", "react/*"],
              message: "src/shared runs in the local service too: import other src/shared modules by relative path, never window code.",
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      "src/components/ui/badge.tsx",
      "src/components/ui/button.tsx",
      "src/components/ui/form.tsx",
      "src/components/ui/navigation-menu.tsx",
      "src/components/ui/toggle.tsx",
    ],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  }
);
