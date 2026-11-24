// Guards the decisions the repository was seeded with: hosted-era surfaces
// stay out, the project is AGPL-3.0-or-later, and AGENTS.md is the one
// agent-instructions file.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter((path) => path && existsSync(path));
const read = (path: string) => readFileSync(path, "utf8");

describe("repository hygiene", () => {
  it("leaves out the hosted-era surfaces, tooling and artefacts", () => {
    const excluded = [
      /^site\//,
      /^console\//,
      /^email-previews\//,
      /^worker\/site\//,
      /^worker\/wrangler\.(site|console|holding)\.jsonc$/,
      /^worker\/scripts\/deploy.*\.sh$/,
      /^vite\.config\.(site|console)\.ts$/,
      /^tailwind\.config\.site\.ts$/,
      /^tools\/(seed-demo-org|capture-site-shots|generate-sitemap)\.ts$/,
      /^dist[^/]*\//,
      /(^|\/)(\.fallow|test-results|tmp)\//,
      /(^|\/)[^/]* 2(\.[^/]*)?$/, // Finder duplicates such as "index 2.html"
      /^public\/(airbnb_icon|booking_icon)\.png$/,
      /^public\/maps\//,
      /lordicon/i,
    ];
    expect(tracked.filter((path) => excluded.some((rule) => rule.test(path)))).toEqual([]);
  });

  it("is licensed AGPL-3.0-or-later in the licence file and every manifest", () => {
    expect(read("LICENSE")).toMatch(/^\s*GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/);
    expect(tracked.filter((path) => /^(LICEN[CS]E|COPYING)/i.test(path))).toEqual(["LICENSE"]);

    const manifests = tracked.filter((path) => path.endsWith("package.json"));
    expect(manifests).toContain("package.json");
    for (const manifest of manifests) {
      expect({ manifest, license: JSON.parse(read(manifest)).license }).toEqual({
        manifest,
        license: "AGPL-3.0-or-later",
      });
    }
  });

  it("has exactly one agent-instructions file, which the per-tool names point to", () => {
    expect(read("AGENTS.md").length).toBeGreaterThan(1000);
    expect(read("CLAUDE.md").trim()).toBe("@AGENTS.md");
    expect(read("GEMINI.md").trim()).toBe("@AGENTS.md");

    const perToolInstructions =
      /^(\.claude|\.agents|\.cursor|\.opencode|\.codex|\.windsurf|\.gemini)\/|^(\.cursorrules|\.windsurfrules|\.impeccable\.md|skills-lock\.json|\.github\/copilot-instructions\.md)$/;
    expect(tracked.filter((path) => perToolInstructions.test(path))).toEqual([]);
  });

  it("looks nothing up online: no registry, address, geocoding, map or avatar-link code", () => {
    const code = tracked.filter(
      (path) =>
        (/^(src|worker\/src)\/.*\.(ts|tsx|css)$/.test(path) && !/\.test\.tsx?$/.test(path)) ||
        /(^|\/)(package\.json|\.dev\.vars\.example|wrangler\.jsonc)$/.test(path),
    );
    const lookups =
      /\/api\/(business-registry|gemi-lookup|address)\/|avatar-source|GEMI_API_KEY|GOOGLE_PLACES_API_KEY|places\.googleapis|businessportal\.gr|nominatim|photon\.komoot|cartocdn|["'.]leaflet[-."'/]/i;
    expect(code.filter((path) => lookups.test(read(path)))).toEqual([]);
  });

  it("keeps hosted-era operational details out of the agent instructions", () => {
    expect(read("AGENTS.md")).not.toMatch(
      /lmkorvin\.com|workers\.dev|neon\.tech|neonctl|royal-fog|jolly-cherry|sentry\.io|wrangler secret|-R michailkoutsouris/i,
    );
  });
});
