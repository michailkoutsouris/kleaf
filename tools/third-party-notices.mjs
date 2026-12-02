// Writes THIRD-PARTY-NOTICES.md: the licence of every third-party package whose
// code ships in the app, plus the bundled fonts, datasets and copied code. A
// package ships when the SPA bundle or a desktop shell bundle renders its code,
// or when the local service loads it at run time (with its own dependencies).
//
//   node tools/third-party-notices.mjs           regenerate the file
//   node tools/third-party-notices.mjs --check   fail if it is out of date, or if a
//                                                package's licence is not allowed
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "THIRD-PARTY-NOTICES.md");

// Licences a bundled package may carry (SPDX ids). Anything else fails --check
// unless the package is in PENDING_REMOVAL with the ticket that removes it.
const ALLOWED = new Set([
  "MIT", "MIT-0", "ISC", "0BSD", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "BlueOak-1.0.0",
  "CC0-1.0", "Unlicense", "Zlib", "Python-2.0", "MPL-2.0", "OFL-1.1", "CC-BY-4.0",
]);
// Package name -> the ticket that removes it before the first release (none at present).
const PENDING_REMOVAL = {};
// Manifests that declare no licence, with the licence their own licence file states.
const LICENCE_FROM_FILE = { "png-js": "MIT" };
// Sources compiled into a package's native addon, whose own notices must travel with it.
const COMPILED_SOURCES = { "better-sqlite3-multiple-ciphers": "deps/sqlite3/sqlite3.c" };

/** True when an SPDX expression (AND, OR, WITH, parentheses) is met by allowed licences only. */
export function licenceAllowed(expression) {
  const tokens = String(expression).match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const term = () => {
    if (tokens[at] === "(") {
      at++;
      const value = either();
      if (tokens[at++] !== ")") at = Infinity;
      return value;
    }
    const allowed = ALLOWED.has(tokens[at++]);
    if (tokens[at] === "WITH") at += 2;
    return allowed;
  };
  const both = () => {
    let value = term();
    while (tokens[at] === "AND") {
      at++;
      value = term() && value;
    }
    return value;
  };
  const either = () => {
    let value = both();
    while (tokens[at] === "OR") {
      at++;
      value = both() || value;
    }
    return value;
  };
  return either() && at === tokens.length;
}

const packageDirOf = (file) => {
  const parts = file.split(/[\\/]/);
  const at = parts.lastIndexOf("node_modules");
  if (at < 0 || at + 1 >= parts.length) return null;
  return parts.slice(0, at + (parts[at + 1].startsWith("@") ? 3 : 2)).join(sep);
};

/** Packages whose code the SPA bundle renders, or whose CSS it includes. */
async function spaPackages() {
  const { build } = await import("vite");
  const dirs = new Set();
  await build({
    root: ROOT,
    configFile: join(ROOT, "vite.config.ts"),
    logLevel: "silent",
    build: { write: false },
    plugins: [
      {
        name: "collect-bundled-packages",
        generateBundle(_options, bundle) {
          const ids = [];
          for (const output of Object.values(bundle))
            if (output.type === "chunk")
              for (const [id, module] of Object.entries(output.modules)) if (module.renderedLength > 0) ids.push(id);
          for (const id of this.getModuleIds()) if (/\.css$/.test(id.split("?")[0])) ids.push(id);
          for (const id of ids) {
            const dir = packageDirOf(id.replace(/^\0/, "").split("?")[0]);
            if (dir) dirs.add(dir);
          }
        },
      },
    ],
  });
  return dirs;
}

/** Packages the desktop shell bundles, and those the service bundle loads from worker/node_modules. */
async function desktopPackages() {
  const { build } = await import("esbuild");
  const { desktopBundles } = await import("../desktop/bundles.mjs");
  const dirs = new Set();
  // As run from source: the service's packages stay external, each listed with its dependencies.
  for (const options of desktopBundles(".", false)) {
    const { metafile } = await build({ ...options, write: false, metafile: true, logLevel: "silent", absWorkingDir: ROOT });
    for (const input of Object.keys(metafile.inputs)) {
      const dir = packageDirOf(join(ROOT, input));
      if (dir) dirs.add(dir);
    }
    if (!options.packages) continue; // the main process and preload: electron is the runtime, not a shipped package
    const builtins = new Set(builtinModules);
    for (const output of Object.values(metafile.outputs))
      for (const { path, external } of output.imports) {
        const name = path.split("/").slice(0, path.startsWith("@") ? 2 : 1).join("/");
        if (external && !path.startsWith("node:") && !builtins.has(name)) addWithDependencies(join(ROOT, "worker"), name, dirs);
      }
  }
  return dirs;
}

/** Resolves `name` from `fromDir` as Node does, and adds it and its installed dependencies. */
function addWithDependencies(fromDir, name, dirs) {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) {
      if (dirs.has(candidate)) return;
      dirs.add(candidate);
      const manifest = JSON.parse(readFileSync(join(candidate, "package.json"), "utf8"));
      for (const dependency of Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies }))
        addWithDependencies(candidate, dependency, dirs);
      return;
    }
    if (dir === dirname(dir)) return; // not installed: an optional dependency for another platform
  }
}

/** Licence notices of the sources compiled into a package (BSD and MIT blocks need copying). */
function compiledNotices(dir, source) {
  const code = readFileSync(join(dir, source), "utf8");
  const notices = new Map();
  for (const [block] of code.matchAll(/\/\*[\s\S]*?\*\//g))
    if (/Redistribution and use in source and binary forms|Permission is hereby granted/.test(block))
      notices.set(block.replace(/\s+/g, " "), block);
  return [...notices.values()];
}

function describe(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const declared =
    typeof manifest.license === "string" ? manifest.license : manifest.license?.type ?? manifest.licenses?.map((l) => l.type ?? l).join(" OR ");
  const files = readdirSync(dir).filter((file) => /^(licen[cs]e|copying|notice)([.-].*)?$/i.test(file)).sort();
  const texts = files.map((file) => readFileSync(join(dir, file), "utf8").trim());
  if (COMPILED_SOURCES[manifest.name]) texts.push(...compiledNotices(dir, COMPILED_SOURCES[manifest.name]));
  return { name: manifest.name, version: manifest.version, licence: declared ?? LICENCE_FROM_FILE[manifest.name] ?? "UNKNOWN", texts };
}

/** The standard text of an SPDX licence, for packages that ship no licence file. */
function standardText(id) {
  for (const file of [`LICENSES/${id}.txt`, `tools/licence-texts/LICENSE-${id}.txt`])
    if (existsSync(join(ROOT, file))) return readFileSync(join(ROOT, file), "utf8").trim();
  return null;
}

// Line endings are normalised: the repository stores text with LF (.gitattributes).
const fence = (text) => "````text\n" + text.replace(/\r\n?/g, "\n") + "\n````";

function render(packages) {
  const electron = describe(join(ROOT, "node_modules/electron"));
  const withoutFile = [...new Set(packages.filter((p) => !p.texts.length).map((p) => p.licence))].sort();
  const missing = withoutFile.filter((id) => !standardText(id));
  if (missing.length) throw new Error(`No standard text for ${missing.join(", ")}: add tools/licence-texts/LICENSE-<id>.txt`);

  return `<!-- Generated by tools/third-party-notices.mjs. Do not edit by hand. -->
# Third-party notices

LM Korvin is free software under the GNU Affero General Public License,
version 3 or later (\`LICENSE\`). It ships the third-party works below, each
under its own licence: the fonts, the datasets, copied source code, Electron
and every npm package whose code is in the app, with the licence texts and
notices their authors require to travel with them.

## Fonts

The interface fonts, Inter and JetBrains Mono, are the npm packages
\`@fontsource-variable/inter\` and \`@fontsource-variable/jetbrains-mono\`
(SIL Open Font License 1.1), listed with their licence files under Packages
below. The PDF font in \`public/fonts/\` (Noto Sans) is under the same licence;
\`public/fonts/OFL.txt\` ships beside it in every build:

${fence(readFileSync(join(ROOT, "public/fonts/OFL.txt"), "utf8").trim())}

## Datasets

- **ESCO occupations** (\`src/lib/official-job-titles.ts\`, the optional job
  titles): © European Union, ESCO v1.2.1,
  https://esco.ec.europa.eu/en/use-esco/download. Reused under the
  Commission's reuse policy (Decision 2011/833/EU) and licensed under CC BY 4.0,
  https://creativecommons.org/licenses/by/4.0/. Changed: reduced to
  identifiers, codes and the Greek and English preferred labels.
- **NACE Rev. 2.1** (\`data/greek-starter-catalog.json\`, the Greek starter
  catalog, and the section titles in \`src/lib/naceSectors.ts\` and
  \`worker/src/lib/naceSectors.ts\`): class codes and Greek titles from
  Commission Delegated Regulation (EU) 2023/137, © European Union, reused under
  Decision 2011/833/EU and licensed under CC BY 4.0,
  https://creativecommons.org/licenses/by/4.0/. Changed: the item type and unit
  columns are LM Korvin's own.
- **Country data** (\`worker/src/lib/geo-data.ts\`): generated from the
  i18n-iso-countries and libphonenumber-js packages, whose MIT notices are
  under Packages below.

## Copied source code

Several primitives in \`src/components/ui/\` started as components generated by
the shadcn/ui command line (https://ui.shadcn.com), under the MIT License:

${fence(standardText("MIT").replace("<year> <copyright holders>", "2023 shadcn"))}

The Fade Arc in the startup screen and shared loading indicator comes from
Loading UI (https://www.loading-ui.com/docs/components/fade-arc).

${fence(standardText("MIT").replace("<year> <copyright holders>", "2026 Bartosz Zagrodzki"))}

## Electron

The desktop app runs on Electron ${electron.version} (${electron.licence}). Chromium's
notices, and those of the other software inside Electron, ship beside the
Electron binary as \`LICENSES.chromium.html\`.

${electron.texts.map(fence).join("\n\n")}

## Packages

${packages.length} npm packages ship in the app. A package that ships no licence
file of its own is under the standard text of its licence, at the end.

${packages
  .map(
    ({ name, version, licence, texts, pending }) =>
      `### ${name} ${version}\n\nLicence: ${licence}${pending ? ` (not redistributable: removed by ticket ${pending} before the first release)` : ""}\n\n` +
      (texts.length ? texts.map(fence).join("\n\n") : `The package ships no licence file; see ${licence} under Standard licence texts.`),
  )
  .join("\n\n")}

## Standard licence texts

${withoutFile.map((id) => `### ${id}\n\n${fence(standardText(id))}`).join("\n\n")}
`;
}

async function main() {
  const dirs = new Set([...(await spaPackages()), ...(await desktopPackages())]);
  const byId = new Map();
  for (const dir of dirs) {
    const info = describe(dir);
    if (info.name !== "electron") byId.set(`${info.name}@${info.version}`, { ...info, pending: PENDING_REMOVAL[info.name] });
  }
  const packages = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));
  const refused = packages.filter((p) => !p.pending && !licenceAllowed(p.licence));
  const notices = render(packages);

  if (process.argv.includes("--check")) {
    for (const p of refused)
      console.error(`${p.name}@${p.version} is licensed ${p.licence}, which is not on the allowed list in tools/third-party-notices.mjs.`);
    const stale = !existsSync(OUT) || readFileSync(OUT, "utf8") !== notices;
    if (stale) console.error("THIRD-PARTY-NOTICES.md is out of date: run node tools/third-party-notices.mjs and commit it.");
    process.exit(refused.length || stale ? 1 : 0);
  }
  writeFileSync(OUT, notices);
  console.log(`Wrote THIRD-PARTY-NOTICES.md: ${packages.length} packages.`);
  for (const p of refused) console.warn(`Not allowed: ${p.name}@${p.version} is licensed ${p.licence}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
