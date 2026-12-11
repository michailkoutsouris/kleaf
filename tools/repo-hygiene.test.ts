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
const manifests = tracked.filter((path) => path.endsWith("package.json"));
const lockfiles = tracked.filter((path) => path.endsWith("bun.lock"));
/** A manifest's dependency and devDependency names. */
const dependencyNames = (manifest: string) => {
  const { dependencies = {}, devDependencies = {} } = JSON.parse(read(manifest));
  return Object.keys({ ...dependencies, ...devDependencies });
};

describe("repository hygiene", () => {
  it("leaves out the hosted-era surfaces, tooling and artefacts", () => {
    const excluded = [
      /^site\//,
      /^console\//,
      /^email-previews\//,
      /^service\/site\//,
      /^service\/wrangler\.(site|console|holding)\.jsonc$/,
      /^service\/scripts\/deploy.*\.sh$/,
      /^vite\.config\.(site|console)\.ts$/,
      /^tailwind\.config\.site\.ts$/,
      /^tools\/(seed-demo-org|capture-site-shots|generate-sitemap)\.ts$/,
      /^dist[^/]*\//,
      /(^|\/)(\.fallow|test-results|tmp)\//,
      /(^|\/)[^/]* 2(\.[^/]*)?$/, // Finder duplicates such as "index 2.html"
      /^public\/(airbnb_icon|booking_icon)\.png$/,
      /^public\/maps\//,
      /lordicon/i,
      /^public\/(_headers|robots\.txt)$/, // web hosting: static-asset headers, crawler rules
      /(^|\/)PrivacyPolicy\.tsx$/, // the hosted service's policy: accounts, Gmail, "our servers"
    ];
    expect(tracked.filter((path) => excluded.some((rule) => rule.test(path)))).toEqual([]);
  });

  it("keeps every feature in its own src/features/<module id>/ folder", async () => {
    const { MODULES } = await import("../src/lib/modules");
    const ids = Object.keys(MODULES);
    const folders = new Set(tracked.filter((path) => path.startsWith("src/features/")).map((path) => path.split("/")[2]));
    expect({ unknown: [...folders].filter((folder) => !ids.includes(folder)), missing: ids.filter((id) => !folders.has(id)) }).toEqual({ unknown: [], missing: [] });
    // The old split: pages in src/pages, their parts in src/components/<feature>/.
    expect(tracked.filter((path) => path.startsWith("src/pages/") || ids.some((id) => path.startsWith(`src/components/${id}/`)))).toEqual([]);
  });

  it("is licensed AGPL-3.0-or-later in the licence file and every manifest", () => {
    expect(read("LICENSE")).toMatch(/^\s*GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/);
    expect(tracked.filter((path) => /^(LICEN[CS]E|COPYING)[^/]*$/i.test(path))).toEqual(["LICENSE"]);
    // REUSE keeps the texts of the licences the files use in LICENSES/, the project's own among them.
    expect(tracked).toContain("LICENSES/AGPL-3.0-or-later.txt");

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

    const code = tracked.filter((path) => /\.(tsx?|m?js|jsonc?|example)$/.test(path) && path !== "tools/repo-hygiene.test.ts");
    const assistantIdentifiers =
      /\bagent_(conversations|messages|usage|jobs)\b|\bANTHROPIC_API_KEY\b|\bBRO_(ENABLED|MODEL|EXTRACT_MODEL|DAILY_TOKEN_BUDGET)\b/;
    expect(code.filter((path) => assistantIdentifiers.test(read(path)))).toEqual([]);

    // The AI provider SDK, and SheetJS 0.18.5, which only the assistant used.
    const removed = ["@anthropic-ai/sdk", "xlsx"];
    for (const manifest of manifests) {
      const names = dependencyNames(manifest);
      expect({ manifest, removed: names.filter((name) => removed.includes(name)) }).toEqual({ manifest, removed: [] });
    }
    for (const lockfile of lockfiles) {
      expect({ lockfile, sdk: /"(@anthropic-ai\/sdk|xlsx)@/.test(read(lockfile)) }).toEqual({ lockfile, sdk: false });
    }

    for (const doc of ["AGENTS.md", "README.md", "docs/external-effects-registry.md"]) {
      expect({ doc, mentions: read(doc).match(/B\.R\.O\.|\bbro[-./]|in-app (AI )?assistant/gi) }).toEqual({ doc, mentions: null });
    }
  });

  it("ships no FullCalendar Premium: no staff timeline packages and no scheduler licence key", () => {
    const premium = /"@fullcalendar\/(resource|resource-[a-z-]+|premium-common|scrollgrid|timeline)(@|")/;
    for (const manifest of [...manifests, ...lockfiles]) {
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
    // A skill is a task procedure an agent loads on demand, not a second instructions file.
    const projectSkill = /^\.claude\/skills\/[^/]+\//;
    expect(tracked.filter((path) => perToolInstructions.test(path) && !projectSkill.test(path))).toEqual([]);
  });

  it("looks nothing up online: no registry, address, geocoding, map or avatar-link code", () => {
    const code = tracked.filter(
      (path) =>
        (/^(src|service\/src)\/.*\.(ts|tsx|css)$/.test(path) && !/\.test\.tsx?$/.test(path)) ||
        /(^|\/)package\.json$/.test(path),
    );
    const lookups =
      /\/api\/(business-registry|gemi-lookup|address)\/|avatar-source|GEMI_API_KEY|GOOGLE_PLACES_API_KEY|places\.googleapis|businessportal\.gr|nominatim|photon\.komoot|cartocdn|["'.]leaflet[-."'/]/i;
    expect(code.filter((path) => lookups.test(read(path)))).toEqual([]);
  });

  it("reports nothing and polls nothing: no error reporting, bot challenge, web-era version poll, persisted cache or realtime hub", () => {
    const removed = /sentry|turnstile|^idb-keyval$|^@tanstack\/(query-async-storage-persister|react-query-persist-client)$/i;
    for (const manifest of manifests) {
      const names = [...dependencyNames(manifest), ...(JSON.parse(read(manifest)).trustedDependencies ?? [])];
      expect({ manifest, removed: names.filter((name) => removed.test(name)) }).toEqual({ manifest, removed: [] });
    }
    for (const lockfile of lockfiles) {
      expect({ lockfile, packages: read(lockfile).match(/"@sentry\/[^"@]+@|turnstile[^"]*@|"idb-keyval@|persist-client[^"]*@/gi) }).toEqual({ lockfile, packages: null });
    }

    const code = tracked.filter(
      (path) =>
        /\.(tsx?|m?js|html|jsonc?|example|ya?ml)$/.test(path) && !/(^|\/)(bun\.lock|repo-hygiene\.test\.ts)$/.test(path),
    );
    const identifiers =
      /sentry|turnstile|\/version\.json|\/api\/sync\/|SyncHub|SYNC_HUB|PersistQueryClient|idb-keyval|korvin:sync-cursor|X-Korvin-Sync-Cursor/i;
    expect(code.filter((path) => identifiers.test(read(path)))).toEqual([]);
  });

  it("has no share links: no public document page, link endpoints, link RPCs or link table", () => {
    // Tests may name what they check is gone.
    const code = tracked.filter((path) => /^(src|service\/src|desktop)\/.*\.(tsx?|json)$/.test(path) && !/\.(test|spec)\.tsx?$/.test(path));
    const share = /share[-_ ]?links?\b|shareLinks?|SharePage|share-storage|\/api\/share\b|\/share\/:token|["'`]share\.(createLink|listLinks|revokeLink)/i;
    expect(code.filter((path) => share.test(read(path)))).toEqual([]);
  });

  it("has no scheduled report emails or alert digests: no schedule settings, RPCs, table or cron entry point", () => {
    // Tests may name what they check is gone.
    const code = tracked.filter((path) => /^(src|service\/src|desktop)\/.*\.(tsx?|json)$/.test(path) && !/\.(test|spec)\.tsx?$/.test(path));
    const schedules = /SchedulesSection|schedules-storage|\bschedules\.(listSchedules|saveSchedule|deleteSchedule|runNow)\b|runDueSchedules|reportSchedules|report_schedules|\bscheduled\s*[:(]\s*async/;
    expect(code.filter((path) => schedules.test(read(path)))).toEqual([]);
  });

  it("keeps hosted-era names out of the root configs and the app's code", () => {
    const configs = ["eslint.config.js", "vite.config.ts", "index.html", "tools/audit-classnames.mjs"];
    const hosted = /convex|docker|cloudflare|dist-(site|console)|googlebot|robots/i;
    expect(configs.filter((file) => hosted.test(read(file)))).toEqual([]);
    expect(tracked.filter((path) => /^src\/.*convex/i.test(path))).toEqual([]);
  });

  it("calls the app kleaf everywhere: no LM Korvin name is left", () => {
    // The hosted-era records keep the names of what they describe.
    const history = /^docs\/offline-(research\/|desktop-plan\.md$)|(^|\/)(bun\.lock|repo-hygiene\.test\.ts)$/;
    const text = tracked.filter((path) => !history.test(path) && !/\.(png|ico|icns|jpe?g|gif|webp|woff2?|ttf|otf|pdf)$/i.test(path));
    expect(text.filter((path) => /korvin|\blmk[_-]/i.test(read(path)))).toEqual([]);
  });

  it("keeps hosted-era operational details out of the agent instructions", () => {
    expect(read("AGENTS.md")).not.toMatch(
      /lmkorvin\.com|workers\.dev|neon\.tech|neonctl|royal-fog|jolly-cherry|sentry\.io|wrangler secret|-R michailkoutsouris/i,
    );
  });

  it("has no hosted backend: no Postgres, Neon, Cloudflare Worker, wrangler or deploy scripts", () => {
    const hosted = [
      /^service\/src\/db\//,
      /^service\/src\/index\.ts$/,
      /Postgres\.ts$/,
      /(^|\/)wrangler[^/]*\.(jsonc?|toml)$/,
      /(^|\/)\.dev\.vars/,
      /^service\/scripts\/(check-sync-feed-coverage|integrity-check|activity-reverse-test|pagedata-test|tracking-test)\.ts$/,
      /^service\/scripts\/.*\.sh$/,
      /\.runtime\.test\.ts$|neon[^/]*\.test\.ts$/,
    ];
    expect(tracked.filter((path) => hosted.some((rule) => rule.test(path)))).toEqual([]);

    // Drizzle stays, for the business file only: every config and migration journal is SQLite.
    const drizzle = tracked.filter((path) => /(^|\/)drizzle[^/]*\.config\.ts$|\/meta\/_journal\.json$/.test(path));
    expect(drizzle).toContain("service/drizzle.config.ts");
    expect(drizzle.filter((path) => !/["']?dialect["']?\s*:\s*["']sqlite["']/.test(read(path)))).toEqual([]);

    const removed = /^(@neondatabase\/|@cloudflare\/|wrangler$|neonctl$|pg$|postgres$|@types\/pg$|@types\/ws$|ws$|miniflare$)/;
    for (const manifest of manifests) {
      const names = dependencyNames(manifest);
      const { scripts = {} } = JSON.parse(read(manifest));
      expect({ manifest, removed: names.filter((name) => removed.test(name)) }).toEqual({ manifest, removed: [] });
      const hostedScripts = Object.entries(scripts as Record<string, string>).filter(
        ([name, command]) => /deploy|db:(migrate|push|check)|sync-feed/.test(name) || /wrangler|drizzle-kit (migrate|push)|neonctl/.test(command),
      );
      expect({ manifest, hostedScripts }).toEqual({ manifest, hostedScripts: [] });
    }
    for (const lockfile of lockfiles) {
      expect({ lockfile, packages: read(lockfile).match(/"(@neondatabase\/[^"@]+|@cloudflare\/[^"@]+|wrangler|workerd|neonctl|miniflare|pg|postgres)@/g) }).toEqual({
        lockfile,
        packages: null,
      });
    }

    // Handlers build for the local service only: no Postgres dialect, Worker binding, deferred work or Workers type.
    const code = tracked.filter((path) => /^(service\/(src|tests|scripts|native)|src|desktop)\/.*\.(tsx?|m?js)$/.test(path));
    const workerOnly =
      /drizzle-orm\/(pg-core|neon|node-postgres|postgres-js)|@neondatabase|cloudflare:workers|@cloudflare\/workers-types|\bwaitUntil\b|\bExecutionContext\b|\bDurableObject|\bR2Bucket\b|\bKVNamespace\b|\bD1Database\b|\bDATABASE_URL\b/;
    expect(code.filter((path) => workerOnly.test(read(path)))).toEqual([]);
    expect(read("service/tsconfig.json")).not.toMatch(/workers-types|cloudflare/);

    // The agent instructions and contributor docs describe the local service, SQLite and the desktop shell only.
    for (const doc of ["AGENTS.md", "CONTRIBUTING.md", "README.md", "docs/offline-build.md"]) {
      // "Worker" is the hosted Cloudflare Worker; the service/ folder keeps its lower-case name.
      const mentions = read(doc).match(/neon|wrangler|cloudflare|postgres|bun run deploy|deploy:|DATABASE_URL|\.dev\.vars|\bWorkers?\b(?!\/)/gi)?.filter((m) => !/^worker$/.test(m));
      expect({ doc, mentions: mentions?.length ? mentions : null }).toEqual({ doc, mentions: null });
    }
  });

  it("sends no email: no delivery code, provider SDK or provider configuration", () => {
    const providers = /^(resend|nodemailer|@sendgrid\/.*|mailgun.*|postmark|@aws-sdk\/client-ses.*|emailjs.*)$/;
    for (const manifest of manifests) {
      const names = dependencyNames(manifest);
      expect({ manifest, providers: names.filter((name) => providers.test(name)) }).toEqual({ manifest, providers: [] });
    }
    for (const lockfile of lockfiles) {
      expect({ lockfile, providers: read(lockfile).match(/"(resend|nodemailer|postmark)@/g) }).toEqual({ lockfile, providers: null });
    }
    const code = tracked.filter(
      (path) => /^(service|src|desktop)\/.*\.(tsx?|m?js|jsonc?)$/.test(path) && !/(^|\/)bun\.lock$/.test(path),
    );
    const delivery = /RESEND_|api\.resend\.com|from ["']resend["']|\bsendMail\b|nodemailer|smtp\.|\bSMTP_/;
    expect(code.filter((path) => delivery.test(read(path)))).toEqual([]);
    expect(tracked.filter((path) => /^service\/src\/lib\/(email|resend-effect|external-effect|external-intents)\.ts$/.test(path))).toEqual([]);
  });

  it("declares Bun 1.4.5 or later and runs the handler suites under Electron's Node on every desktop OS", () => {
    const atLeast = (version: string, floor: number[]) => {
      const parts = version.replace(/^[^0-9]*/, "").split(".").map(Number);
      for (let i = 0; i < floor.length; i++) if ((parts[i] ?? 0) !== floor[i]) return (parts[i] ?? 0) > floor[i];
      return true;
    };
    for (const manifest of ["package.json", "service/package.json"]) {
      const bun = JSON.parse(read(manifest)).engines?.bun ?? "";
      expect({ manifest, bun, ok: /^>=/.test(bun) && atLeast(bun, [1, 4, 5]) }).toMatchObject({ manifest, ok: true });
    }
    const workflows = tracked.filter((path) => /^\.github\/workflows\/.*\.ya?ml$/.test(path));
    for (const workflow of workflows) {
      const versions = [...read(workflow).matchAll(/bun-version:\s*([^\s]+)/g)].map((m) => m[1]);
      expect({ workflow, old: versions.filter((v) => !atLeast(v, [1, 4, 5])) }).toEqual({ workflow, old: [] });
      // CI needs no repository secrets.
      expect({ workflow, secrets: read(workflow).match(/\$\{\{\s*secrets\./g) }).toEqual({ workflow, secrets: null });
    }

    // The Node major the pinned Electron ships (`ELECTRON_RUN_AS_NODE=1 electron -p process.versions.node`):
    // bumping Electron adds its row here and moves CI's handler job onto that Node.
    const electron = JSON.parse(read("package.json")).devDependencies.electron as string;
    const electronNode: Record<string, number> = { "45": 24 };
    const nodeMajor = electronNode[electron.replace(/^[^0-9]*/, "").split(".")[0]];
    expect({ electron, nodeMajor }).toEqual({ electron, nodeMajor: expect.any(Number) });

    const ci = read(".github/workflows/ci.yml");
    const rest = ci.slice(ci.indexOf("\n  local-service:") + 1);
    const end = rest.slice(1).search(/\n {2}[a-z][a-z0-9-]*:\n/);
    const block = end === -1 ? rest : rest.slice(0, end + 1);
    for (const os of ["ubuntu", "macos", "windows"]) expect({ os, inMatrix: new RegExp(`\\b${os}-`).test(block) }).toEqual({ os, inMatrix: true });
    expect(block).toMatch(new RegExp(`\\bnode(-version)?:\\s*\\[?${nodeMajor}\\b`));
    expect(block).toMatch(/vitest\.local\.config\.ts/);
  });
});
