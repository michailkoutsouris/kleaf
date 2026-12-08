// Keeps the project policies true to the repository: the files contributors,
// security researchers, fork publishers and business owners rely on exist,
// say what the spec requires, and name only commands and key slots that exist.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { licenceAllowed } from "./third-party-notices.mjs";

const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
const assets = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "public", "data"], {
  encoding: "utf8",
}).split("\0").filter((file) => file && existsSync(file));
const scripts = (manifest: string) => Object.keys(JSON.parse(read(manifest)).scripts ?? {});

/** The commands between the quickstart markers, as tools/quickstart.sh runs them. */
const quickstartCommands = (guide: string) =>
  (guide.match(/<!-- quickstart -->\s*```sh\n([\s\S]*?)```\s*<!-- \/quickstart -->/)?.[1] ?? "")
    .split("\n")
    .map((line) => line.replace(/\s+#.*$/, "").trim())
    .filter(Boolean);

/** Every `bun run <script>` a guide names exists in the package it runs in. */
function expectScriptsExist(guide: string) {
  for (const [, cwd, script] of guide.matchAll(/bun run (?:--cwd (\S+) )?([\w:-]+)/g)) {
    const manifest = cwd ? `${cwd}/package.json` : "package.json";
    expect({ script, in: manifest, exists: scripts(manifest).includes(script) }).toEqual({ script, in: manifest, exists: true });
  }
}

describe("project policies", () => {
  it("the security policy offers private vulnerability reporting, a response process and supported versions", () => {
    const policy = read("SECURITY.md");
    expect(policy).toContain("https://github.com/michailkoutsouris/kleaf/security/advisories/new");
    expect(policy).toMatch(/^## Supported versions/m);
    expect(policy).toMatch(/^## How a report is handled/m);
    expect(policy).toMatch(/\d+ days/);
    expect(policy).toContain("docs/encryption-threat-model.md");
  });

  it("the code of conduct names its reporting channel and keeps the Contributor Covenant attribution", () => {
    const conduct = read("CODE_OF_CONDUCT.md");
    expect(conduct).toContain("Contributor Covenant, version 3.0");
    expect(conduct).toContain("CC BY-SA 4.0");
    expect(conduct).not.toContain("[NOTE:");
    expect(conduct).toMatch(/^## Reporting an Issue[\s\S]*security\/advisories\/new/m);
  });

  it("governance says who decides and how maintainers are added", () => {
    const governance = read("GOVERNANCE.md");
    expect(governance).toMatch(/^## Who decides/m);
    expect(governance).toMatch(/^## Becoming a maintainer/m);
    expect(governance).toContain("CODE_OF_CONDUCT.md");
  });

  it("the trademark policy makes modified builds rename and lists what is allowed without asking", () => {
    const policy = read("TRADEMARKS.md");
    expect(policy).toMatch(/^## Modified builds must use a different name/m);
    expect(policy).toMatch(/^## Allowed without asking/m);
    expect(policy).toContain("based on kleaf");
  });

  it("the contributor guide explains DCO sign-off and has a quickstart that needs no keys", () => {
    const guide = read("CONTRIBUTING.md");
    expect(guide).toContain("git commit -s");
    expect(guide).toContain("Signed-off-by:");
    expect(guide).toContain("https://developercertificate.org/");

    const commands = quickstartCommands(guide);
    expect(commands[0]).toMatch(/^git clone https:\/\/github\.com\/michailkoutsouris\/kleaf\.git$/);
    for (const step of ["bun install", "bun run desktop", "bun run test:frontend", "bun run --cwd service test:local"])
      expect(commands.some((command) => command.startsWith(step)), step).toBe(true);
    // No account, key or secret: nothing to export, sign in to or copy from an example env file.
    expect(commands.filter((command) => /\b(export|login|auth)\b|=|\.env|\.dev\.vars|KEY|TOKEN|SECRET|DATABASE_URL/i.test(command))).toEqual([]);
    expectScriptsExist(guide);
  });

  it("the offline build guide lists its prerequisites and builds with no network", () => {
    const guide = read("docs/offline-build.md");
    expect(guide).toMatch(/^## Prerequisites/m);
    expect(guide).toMatch(/^## Fetch the dependencies once/m);
    expect(guide).toMatch(/^## Build without network access/m);
    for (const build of ["bun run build", "bun run desktop:build", "bun run desktop:package"]) expect(guide).toContain(build);
    expect(guide).toMatch(/electron-builder/);
    expectScriptsExist(guide);
  });

  it("the redistribution review names every bundled asset and dataset", () => {
    const review = read("docs/redistribution-review.md");
    const datasets = [
      "src/lib/official-job-titles.ts",
      "src/lib/naceSectors.ts",
      "service/src/lib/naceSectors.ts",
      "service/src/lib/geo-data.ts",
      "src/lib/translations/",
    ];
    const bundled = [...assets, ...datasets];
    expect(bundled.filter((path) => !review.includes(`\`${path}\``))).toEqual([]);
  });

  it("the encryption threat model covers what it protects, what it does not, and every key slot the app offers", () => {
    const model = read("docs/encryption-threat-model.md");
    expect(model).toMatch(/^## What encryption protects/m);
    expect(model).toMatch(/^## What encryption does not protect/m);
    for (const threat of [/stolen (disk|computer)/i, /stolen backup/i, /other (OS )?accounts/i, /malware/i, /unlocked computer/i, /agent grant/i, /export/i])
      expect(model).toMatch(threat);

    // The slots of the key envelope the app actually writes; a new slot needs its own section.
    const envelope = read("service/src/local/envelope.ts");
    const slots = [...(envelope.match(/slots: \{([^}]*)\}/)?.[1] ?? "").matchAll(/(\w+)\??:/g)].map(([, slot]) => slot);
    expect(slots).toEqual(["passphrase", "recovery", "keyring"]);
    for (const slot of slots) expect(model).toMatch(new RegExp(`^### The ${slot} (key )?slot`, "m"));
    expect(model).toMatch(/^### Device unlock/m);
  });

  it("no policy or comment denies the automatic update check (ADR-0004)", () => {
    const denials = /no automatic update|never contacts/i;
    const files = ["SECURITY.md", "docs/encryption-threat-model.md", "src/lib/project-links.ts", "README.md", "CONTRIBUTING.md"];
    expect(files.filter((file) => denials.test(read(file)))).toEqual([]);
    for (const file of ["SECURITY.md", "docs/encryption-threat-model.md"]) expect(read(file), file).toContain("docs/updates.md");
  });

  it("REUSE metadata gives the fonts the copyright lines their OFL notice ships with", () => {
    const reuse = read("REUSE.toml");
    const fontCopyrights = read("public/fonts/OFL.txt").match(/^Copyright .+$/gm) ?? [];
    expect(fontCopyrights.length).toBeGreaterThan(0);
    for (const line of fontCopyrights) expect(reuse).toContain(line.replace(/^Copyright /, ""));
  });

  it("the README links every policy", () => {
    const readme = read("README.md");
    for (const file of [
      "CONTRIBUTING.md",
      "SECURITY.md",
      "CODE_OF_CONDUCT.md",
      "GOVERNANCE.md",
      "TRADEMARKS.md",
      "THIRD-PARTY-NOTICES.md",
      "docs/offline-build.md",
      "docs/redistribution-review.md",
      "docs/encryption-threat-model.md",
    ]) {
      expect(readme).toContain(file);
      expect(existsSync(file), file).toBe(true);
    }
  });
});

describe("third-party notices licence policy", () => {
  it("allows permissive and font licences, alone, combined or as a choice", () => {
    expect(licenceAllowed("MIT")).toBe(true);
    expect(licenceAllowed("(MIT AND Zlib)")).toBe(true);
    expect(licenceAllowed("(MIT OR GPL-3.0-only)")).toBe(true);
    expect(licenceAllowed("OFL-1.1")).toBe(true);
  });

  it("refuses copyleft-incompatible, non-commercial and unknown licences", () => {
    expect(licenceAllowed("SEE LICENSE IN LICENSE.md")).toBe(false);
    expect(licenceAllowed("CC-BY-NC-ND-4.0")).toBe(false);
    expect(licenceAllowed("MIT AND Hippocratic-2.1")).toBe(false);
    expect(licenceAllowed("(MIT OR Apache-2.0) AND CC-BY-NC-4.0")).toBe(false);
    expect(licenceAllowed("UNKNOWN")).toBe(false);
  });
});
