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
    expect(tracked.filter((path) => /^(LICEN[CS]E|COPYING)[^/]*$/i.test(path))).toEqual(["LICENSE"]);
    // REUSE keeps the texts of the licences the files use in LICENSES/, the project's own among them.
    expect(tracked).toContain("LICENSES/AGPL-3.0-or-later.txt");

    const manifests = tracked.filter((path) => path.endsWith("package.json"));
    expect(manifests).toContain("package.json");
    for (const manifest of manifests) {
      expect({ manifest, license: JSON.parse(read(manifest)).license }).toEqual({
        manifest,
        license: "AGPL-3.0-or-later",
      });
    }
  });

  it("has no in-app AI: no assistant code, tables, AI configuration or AI dependencies", () => {
    // The B.R.O. assistant: its chat page, panel, context and client, server and handler scripts.
    expect(tracked.filter((path) => /(^|\/)(bro\/|bro[-.]|Bro[A-Z])/.test(path))).toEqual([]);

    // worker/drizzle is the applied migration history of the retired Postgres database.
    const code = tracked.filter(
      (path) => /\.(tsx?|m?js|jsonc?|example)$/.test(path) && !path.startsWith("worker/drizzle/") && path !== "tools/repo-hygiene.test.ts",
    );
    const assistantIdentifiers =
      /\bagent_(conversations|messages|usage|jobs)\b|\bANTHROPIC_API_KEY\b|\bBRO_(ENABLED|MODEL|EXTRACT_MODEL|DAILY_TOKEN_BUDGET)\b/;
    expect(code.filter((path) => assistantIdentifiers.test(read(path)))).toEqual([]);

    // The AI provider SDK, and SheetJS 0.18.5, which only the assistant used.
    const removed = ["@anthropic-ai/sdk", "xlsx"];
    for (const manifest of tracked.filter((path) => path.endsWith("package.json"))) {
      const { dependencies = {}, devDependencies = {} } = JSON.parse(read(manifest));
      const names = Object.keys({ ...dependencies, ...devDependencies });
      expect({ manifest, removed: names.filter((name) => removed.includes(name)) }).toEqual({ manifest, removed: [] });
    }
    for (const lockfile of tracked.filter((path) => path.endsWith("bun.lock"))) {
      expect({ lockfile, sdk: /"(@anthropic-ai\/sdk|xlsx)@/.test(read(lockfile)) }).toEqual({ lockfile, sdk: false });
    }

    for (const doc of ["AGENTS.md", "README.md", "docs/external-effects-registry.md"]) {
      expect({ doc, mentions: read(doc).match(/B\.R\.O\.|\bbro[-./]|in-app (AI )?assistant/gi) }).toEqual({ doc, mentions: null });
    }
  });

  it("ships no FullCalendar Premium: no staff timeline packages and no scheduler licence key", () => {
    const premium = /"@fullcalendar\/(resource|resource-[a-z-]+|premium-common|scrollgrid|timeline)(@|")/;
    for (const manifest of tracked.filter((path) => path.endsWith("package.json") || path.endsWith("bun.lock"))) {
      expect({ manifest, premium: premium.test(read(manifest)) }).toEqual({ manifest, premium: false });
    }
    // Tests may name the removed view, e.g. to check a stale cached choice falls back.
    const source = tracked.filter((path) => /^(src|desktop)\/.*\.(tsx?|css)$/.test(path) && !/\.(test|spec)\./.test(path));
    expect(source.filter((path) => /schedulerLicenseKey|resourceTimeline|NonCommercial/.test(read(path)))).toEqual([]);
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

  it("reports nothing and polls nothing: no error reporting, bot challenge, web-era version poll, persisted cache or realtime hub", () => {
    const removed = /sentry|turnstile|^idb-keyval$|^@tanstack\/(query-async-storage-persister|react-query-persist-client)$/i;
    for (const manifest of tracked.filter((path) => path.endsWith("package.json"))) {
      const { dependencies = {}, devDependencies = {}, trustedDependencies = [] } = JSON.parse(read(manifest));
      const names = [...Object.keys({ ...dependencies, ...devDependencies }), ...trustedDependencies];
      expect({ manifest, removed: names.filter((name) => removed.test(name)) }).toEqual({ manifest, removed: [] });
    }
    for (const lockfile of tracked.filter((path) => path.endsWith("bun.lock"))) {
      expect({ lockfile, packages: read(lockfile).match(/"@sentry\/[^"@]+@|turnstile[^"]*@|"idb-keyval@|persist-client[^"]*@/gi) }).toEqual({ lockfile, packages: null });
    }

    const code = tracked.filter(
      (path) =>
        /\.(tsx?|m?js|html|jsonc?|example|ya?ml)$/.test(path) &&
        !path.startsWith("worker/drizzle/") &&
        !/(^|\/)(bun\.lock|repo-hygiene\.test\.ts)$/.test(path),
    );
    const identifiers =
      /sentry|turnstile|\/version\.json|\/api\/sync\/|SyncHub|SYNC_HUB|PersistQueryClient|idb-keyval|korvin:sync-cursor|X-Korvin-Sync-Cursor/i;
    expect(code.filter((path) => identifiers.test(read(path)))).toEqual([]);
  });

  it("has no share links: no public document page, link endpoints, link RPCs or link table", () => {
    // Tests may name what they check is gone. The Postgres schema is the retired database's record (#38 deletes it).
    const code = tracked.filter(
      (path) =>
        /^(src|worker\/src|desktop)\/.*\.(tsx?|json)$/.test(path) && !/\.(test|spec)\.tsx?$|^worker\/src\/db\//.test(path),
    );
    const share = /share[-_ ]?links?\b|shareLinks?|SharePage|share-storage|\/api\/share\b|\/share\/:token|["'`]share\.(createLink|listLinks|revokeLink)/i;
    expect(code.filter((path) => share.test(read(path)))).toEqual([]);
  });

  it("has no scheduled report emails or alert digests: no schedule settings, RPCs, table or cron entry point", () => {
    // Tests may name what they check is gone. The Postgres schema is the retired database's record (#38 deletes it).
    const code = tracked.filter(
      (path) =>
        /^(src|worker\/src|desktop)\/.*\.(tsx?|json)$/.test(path) && !/\.(test|spec)\.tsx?$|^worker\/src\/db\//.test(path),
    );
    const schedules = /SchedulesSection|schedules-storage|\bschedules\.(listSchedules|saveSchedule|deleteSchedule|runNow)\b|runDueSchedules|reportSchedules|report_schedules|\bscheduled\s*[:(]\s*async/;
    expect(code.filter((path) => schedules.test(read(path)))).toEqual([]);
    expect(read("worker/wrangler.jsonc")).not.toMatch(/"triggers"|"crons"/);
  });

  it("keeps hosted-era operational details out of the agent instructions", () => {
    expect(read("AGENTS.md")).not.toMatch(
      /lmkorvin\.com|workers\.dev|neon\.tech|neonctl|royal-fog|jolly-cherry|sentry\.io|wrangler secret|-R michailkoutsouris/i,
    );
  });
});
