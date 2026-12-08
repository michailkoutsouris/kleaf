// @vitest-environment node
// A country preset only seeds a business file's editable settings
// (data/country-presets.json): no UI, handler or desktop code branches on a
// country code. Behaviour follows the business file's settings, so adding a
// country is adding data. CI runs this with the frontend suite.
import { countries } from "country-data-list";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import presetFile from "../data/country-presets.json";

const PRESETS: Record<string, { taxId: { prefix: string } | null }> = presetFile.presets;

// Each preset's key, its alpha-3 code (addresses store those) and its tax-ID prefix (Greece's EL).
const CODES = [
  ...new Set(
    Object.entries(PRESETS).flatMap(([key, preset]) => [
      key,
      countries.all.find((country: { alpha2: string }) => country.alpha2 === key)?.alpha3,
      preset.taxId?.prefix,
    ]),
  ),
].filter((code): code is string => Boolean(code));

const quoted = `["'\`](?:${CODES.join("|")})["'\`]`;
const BRANCH = new RegExp(
  [
    `[!=]==?\\s*${quoted}`, // x === "GR"
    `${quoted}\\s*[!=]==?`, // "GR" === x
    `\\bcase\\s+${quoted}`, // case "GR":
    `\\[[^\\]]*${quoted}[^\\]]*\\]\\s*\\.\\s*(?:includes|indexOf)\\(`, // ["GR", "CY"].includes(x)
    `\\.(?:includes|startsWith|endsWith)\\(\\s*${quoted}\\s*\\)`, // codes.includes("GR")
  ].join("|"),
);

const branches = (text: string) => text.split("\n").filter((line) => BRANCH.test(line));

const isCode = (path: string) =>
  /^(src|service\/src|desktop)\/.*\.(tsx?|m?js|cjs)$/.test(path) &&
  !/\.test\.tsx?$|^desktop\/e2e\/|^src\/lib\/translations\//.test(path);

const tracked = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
  .split("\0")
  .filter((path) => path && existsSync(path) && isCode(path));

describe("country presets", () => {
  it("are the only place a country decides anything: no code compares against a country code", () => {
    const found = tracked.flatMap((path) =>
      readFileSync(path, "utf8")
        .split("\n")
        .flatMap((line, index) => (BRANCH.test(line) ? [`${path}:${index + 1}  ${line.trim()}`] : [])),
    );

    expect(found).toEqual([]);
  });

  it("would catch a branch on any preset's code, its alpha-3 code or its tax-ID prefix", () => {
    expect(CODES).toEqual(expect.arrayContaining(["GR", "GRC", "EL", "GB", "GBR", "OTHER"]));
    expect(
      branches(`if (country === "GR") x();
const vat = settings.country !== 'GBR' ? 20 : 0;
switch (code) { case "OTHER": break; }
if (["CY", "MT"].includes(country)) y();
if (prefixes.includes("EL")) z();
const fine = country === preset.country;
setLanguage("el");`),
    ).toHaveLength(5);
  });

  it("covers the UI, the handlers and the desktop shell", () => {
    expect(tracked).toEqual(
      expect.arrayContaining(["src/components/desktop/BusinessFileGate.tsx", "service/src/routes/settings.ts", "desktop/main.ts"]),
    );
  });
});
