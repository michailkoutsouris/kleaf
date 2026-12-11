#!/usr/bin/env node
/**
 * Duplicate-styling audit: finds long className string literals that appear in
 * multiple places. Every hit is a style that exists N times by copy-paste when
 * it should exist once (a ui/ primitive, a cva variant, or an index.css class).
 *
 * Usage:
 *   bun tools/audit-classnames.mjs            # top repeated literals
 *   bun tools/audit-classnames.mjs --min 4    # only literals repeated >= 4x
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src");
const minRepeat = (() => {
  const i = process.argv.indexOf("--min");
  return i === -1 ? 3 : Number(process.argv[i + 1]);
})();

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    // The translation tables hold copy, not classes.
    else if (/\.(tsx|ts)$/.test(name) && !/\.test\./.test(name) && !p.includes("/lib/translations/")) files.push(p);
  }
};
walk(SRC);

// String literals that look like utility-class lists: 4+ classes, 30+ chars.
const LITERAL = /"([^"\n]{30,})"/g;
// Class lists start lowercase (or with `!`/`[`/`-`); UI copy starts with a capital.
const looksLikeClasses = (s) =>
  /^[a-z![-]/.test(s) &&
  s.split(/\s+/).length >= 4 &&
  s.split(/\s+/).every((c) => /^[!a-z0-9:_[\]()/.,%#&>*~+='"-]+$/i.test(c)) &&
  /[a-z]-/.test(s);

const seen = new Map(); // literal -> Set<file>
for (const f of files) {
  const text = readFileSync(f, "utf-8");
  for (const m of text.matchAll(LITERAL)) {
    const lit = m[1].trim().replace(/\s+/g, " ");
    if (!looksLikeClasses(lit)) continue;
    if (!seen.has(lit)) seen.set(lit, new Map());
    const per = seen.get(lit);
    per.set(f, (per.get(f) ?? 0) + 1);
  }
}

const rows = [...seen.entries()]
  .map(([lit, per]) => ({
    lit,
    files: per.size,
    total: [...per.values()].reduce((a, b) => a + b, 0),
    where: [...per.keys()].map((f) => relative(ROOT, f)),
  }))
  .filter((r) => r.total >= minRepeat)
  .sort((a, b) => b.total - a.total);

for (const r of rows) {
  console.log(`\n×${r.total} in ${r.files} file(s):`);
  console.log(`  "${r.lit.length > 110 ? r.lit.slice(0, 110) + "…" : r.lit}"`);
  for (const w of r.where.slice(0, 6)) console.log(`    - ${w}`);
  if (r.where.length > 6) console.log(`    … +${r.where.length - 6} more`);
}
console.log(`\n${rows.length} repeated class literals (>= ${minRepeat} occurrences).`);

/* ------------------------------------------------------------------ */
/*  Structural pattern audit — drift the literal scan can't see.       */
/*  Each finding is a place that bypasses a canonical primitive        */
/*  (see CLAUDE.md "Shared UI primitives").                            */
/* ------------------------------------------------------------------ */

const isUi = (f) => f.includes("/components/ui/");
// Files allowed to use the raw Radix dialog parts (special surfaces).
const RAW_DIALOG_ALLOWED = new Set(["src/components/CommandPalette.tsx"]);
// Reviewed deviations that are deliberate — suppressed to keep the report
// actionable. Re-review before extending this list.
const KNOWN_EXCEPTIONS = new Set([
  "src/features/calendar/CalendarService.tsx", // toolbar month title, not a section header
]);

const findings = [];
for (const f of files) {
  const rel = relative(ROOT, f);
  if (KNOWN_EXCEPTIONS.has(rel)) continue;
  const text = readFileSync(f, "utf-8");
  const lineOf = (idx) => text.slice(0, idx).split("\n").length;

  // 1. FormDialogFooter nested inside a space-y-* wrapper: the wrapper's
  //    child-margin rule squashes the universal mt-8 gap above the actions.
  //    (The footer belongs as a SIBLING after the content wrapper.)
  for (const m of text.matchAll(/<FormDialogFooter/g)) {
    const before = text.slice(0, m.index);
    const opens = [...before.matchAll(/<div\b[^>]*className="[^"]*space-y-[^"]*"[^>]*>/g)];
    if (opens.length === 0) continue;
    const last = opens[opens.length - 1];
    const seg = before.slice(last.index);
    if ((seg.match(/<div\b/g)?.length ?? 0) > (seg.match(/<\/div>/g)?.length ?? 0)) {
      findings.push(`${rel}:${lineOf(m.index)}  FormDialogFooter nested inside a space-y wrapper — move it after the wrapper`);
    }
  }

  // 2. Raw Radix dialog parts outside ui/ — dialogs go through FormDialogShell.
  if (!isUi(f) && !RAW_DIALOG_ALLOWED.has(rel)) {
    for (const m of text.matchAll(/<(Dialog|DialogContent|DialogHeader|DialogSidecarHost|AlertDialog)\b/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  raw <${m[1]}> — use FormDialogShell / FormDialogFooter`);
    }
  }

  // 2b. A <form> in a dialog: dialog bodies are plain elements and the
  //     footer's type="submit" button saves on click (inside a form, a Radix
  //     Select mirrors itself in a native select and drops a value whose
  //     option has not loaded yet).
  if (!isUi(f) && /<(FormDialogShell|ConfirmDialog)\b/.test(text)) {
    for (const m of text.matchAll(/<form\b/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  <form> in a dialog — use a div; the footer's type="submit" button saves`);
    }
  }

  // 2c. A literal DOM id in a dialog: a sidecar pane can render a second
  //     dialog beside its host, and a shared id sends a label's click to the
  //     other pane. Field ids come from useId (`${uid}-name`).
  if (!isUi(f) && /<FormDialogShell\b/.test(text)) {
    for (const m of text.matchAll(/\b(id|htmlFor|aria-describedby|aria-labelledby|aria-controls)="[^"]+"/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  literal ${m[1]} in a dialog — use useId: {\`\${uid}-…\`}`);
    }
    // A template (`row-${index}`) or a constant table of ids is as shared as a literal.
    for (const m of text.matchAll(/\b(id|htmlFor|aria-describedby|aria-labelledby|aria-controls)=\{(?:[^`{}]*\?\s*)?(?:`(?!\$\{(?:uid|id)\})|[A-Z][A-Z_]+[.[])/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  ${m[1]} not from useId in a dialog — start it with \${uid}`);
    }
  }

  // 3. Raw <label>/<Label htmlFor> directly above a form control — field
  //    labels are <FieldLabel>.
  if (!isUi(f)) {
    for (const m of text.matchAll(/<(label|Label)\b[^>]*htmlFor=[^>]*>[\s\S]{0,220}?<(Input|Textarea|Select|MoneyInput)\b/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  <${m[1]} htmlFor> above <${m[2]}> — use <FieldLabel>`);
    }
    for (const m of text.matchAll(/<label\s+className="[^"]*font-medium[^"]*"/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-styled <label> — use <FieldLabel>`);
    }
  }

  // 4. Hand-drawn primitives with a home in ui/: a <kbd> look (Kbd), a caret
  //    rotated by hand (DisclosureChevron), a count pill (Count).
  if (!isUi(f)) {
    for (const m of text.matchAll(/<kbd\b/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  raw <kbd> — use <Kbd>`);
    }
    for (const m of text.matchAll(/<Caret(?:Down|Right)Icon\b[^>]*-?rotate-(?:90|180)/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  caret rotated by hand — use <DisclosureChevron>`);
    }
  }

  // 4b. Form pieces with a home in ui/field.tsx: the required mark is
  //     FieldLabel's `required`, fields side by side are a FieldRow.
  if (!isUi(f)) {
    for (const m of text.matchAll(/className="kleaf-dialog-required"/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-typed required mark — use <FieldLabel required>`);
    }
    for (const m of text.matchAll(/className="grid gap-[34] grid-cols-[23]"/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-typed field grid — use <FieldRow>`);
    }
  }

  // 4d. Lists with a home in ui/list.tsx.
  if (!isUi(f)) {
    for (const m of text.matchAll(/<ul\b[^>]*className="[^"]*(?:divide-y|kleaf-inset-list)/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-built list — use <InsetList> / <ListRow>`);
    }
    for (const m of text.matchAll(/<label\b[^>]*>\s*<Checkbox\b/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-built checkbox row — use <CheckboxRow>`);
    }
    for (const m of text.matchAll(/<button\b[^>]*aria-expanded=[\s\S]{0,200}?<DisclosureChevron/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-wired disclosure — use <DisclosureButton>`);
    }
  }

  // 4i. A dialog list's empty line: <EmptyLine>.
  if (!isUi(f)) {
    for (const m of text.matchAll(/<p className="text-control text-muted-foreground">\s*\{t\("[^"]*"\)\}\s*<\/p>/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-typed empty line — use <EmptyLine>`);
    }
  }

  // 4e. A figure span: <Figure>.
  if (!isUi(f)) {
    for (const m of text.matchAll(/<span className="[^"]*font-mono[^"]*tabular-nums/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-typed figure — use <Figure>`);
    }
  }

  // 4g. The chart kit (ui/chart.tsx, ui/value-line-bar-chart.tsx): colours,
  //     heights and ticks come from CHART_COLOR / CHART_HEIGHT / compactTick.
  if (!isUi(f)) {
    for (const m of text.matchAll(/"hsl\(var\(--|\bh-\[(?:250|280|360)px\]|\/ 1000\)\.toFixed/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-styled chart — use CHART_COLOR / CHART_HEIGHT / compactTick or <ValueLineBarChart>`);
    }
  }

  // 4h. The document-language picker is one component.
  if (!f.endsWith("DocumentLanguageSelect.tsx")) {
    for (const m of text.matchAll(/DOCUMENT_LANGUAGE_OPTIONS\.map\(/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-built language picker — use <DocumentLanguageSelect>`);
    }
  }

  // 4j. A card frame typed by hand: <Card> or .kleaf-frame.
  if (!isUi(f)) {
    for (const m of text.matchAll(/rounded-lg border(?:-hairline)? border-border bg-card/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-typed frame — use <Card> or kleaf-frame`);
    }
  }

  // 4f. The desktop gate: a desktop-only component wraps itself in desktopOnly
  //     (components/desktop/desktop-only.tsx); callers never hand it the API.
  if (!isUi(f)) {
    for (const m of text.matchAll(/api=\{desktop\}|\bdesktop \? </g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-gated desktop component — wrap it in desktopOnly()`);
    }
  }

  // 4c. A hand-drawn error or warning box or line: notices are <Alert tone>,
  //     a field's refusal <FieldError>.
  if (!isUi(f)) {
    for (const m of text.matchAll(/<p\b[^>]*className="[^"]*text-destructive|TONE_TINT\.(?:danger|warning)|(?:bg|border)-(?:destructive|warning)\/|var\(--warning-bg\)/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-drawn notice — use <Alert tone> or <FieldError>`);
    }
  }

  // 5. Hand-rolled section headings — candidates for <SectionHeader> (or
  //    CardTitle inside cards). Review, don't blindly convert.
  if (!isUi(f)) {
    for (const m of text.matchAll(/<h[2-4]\b[^>]*className="[^"]*text-(?:base|lg)\s+font-semibold[^"]*"/g)) {
      findings.push(`${rel}:${lineOf(m.index)}  hand-rolled heading — consider <SectionHeader> / <CardTitle>`);
    }
  }
}

if (findings.length) {
  console.log(`\n—— structural pattern findings (${findings.length}) ——`);
  for (const x of findings) console.log(`  ${x}`);
} else {
  console.log("\nNo structural pattern findings.");
}
