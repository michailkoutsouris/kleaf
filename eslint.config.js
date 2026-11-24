import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist",
      "dist-console",
      "dist-site",
      "desktop/build",
      "test-results",
      // Cloudflare Worker is a separate workspace (own tsconfig + lint/typecheck).
      "worker",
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
      // Guardrails against re-coding shared styles inline. Each banned literal
      // has a canonical home — see CLAUDE.md "Shared UI primitives".
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/components/ui/dialog",
              importNames: ["DialogContent", "DialogHeader", "DialogFooter"],
              message:
                "App dialogs go through FormDialogShell/FormDialogFooter (ui/form-dialog-shell.tsx) — they carry the universal header, scroll body, and footer spacing.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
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
            'Use the shared "korvin-metric-grid" class (src/index.css) for metric-tile grids.',
        },
        {
          selector:
            'Literal[value=/text-xs uppercase tracking-\\[0\\.08em\\] text-muted-foreground/]',
          message:
            'Use the shared "korvin-eyebrow" class (src/index.css) for uppercase micro-headings.',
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
      "no-restricted-syntax": "off",
      "no-restricted-imports": "off",
    },
  },
  {
    files: [
      "src/components/ui/badge.tsx",
      "src/components/ui/button.tsx",
      "src/components/ui/form.tsx",
      "src/components/ui/navigation-menu.tsx",
      "src/components/ui/sonner.tsx",
      "src/components/ui/toggle.tsx",
    ],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  }
);
