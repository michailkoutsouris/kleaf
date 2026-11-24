import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE_ROOTS = ["src/lib", "src/components", "src/context", "src/pages"];

const FORBIDDEN_LOCAL_COLLECTIONS = [
  "platformCredentials",
  "platformSyncLogs",
  "platformWebhooks",
  "processedEmails",
];

const FORBIDDEN_SECRET_FIELDS = [
  "accessToken",
  "refreshToken",
  "access_token",
  "refresh_token",
  "clientSecret",
  "client_secret",
  "encryptedSecret",
  "oauthToken",
];

const FORBIDDEN_FIELD_PATTERNS = FORBIDDEN_SECRET_FIELDS.map(
  (field) => new RegExp(`putLocalRecord[^;]*${field}|writeQuerySnapshot[^;]*${field}`),
);

function walk(directory: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(directory)) {
    const full = join(directory, entry);
    const info = statSync(full);
    if (info.isDirectory()) {
      out.push(...walk(full));
      continue;
    }
    if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe("platform credentials / email sync local-first boundary", () => {
  const sourceFiles = SOURCE_ROOTS.flatMap((root) => walk(root));

  it.each(FORBIDDEN_LOCAL_COLLECTIONS)(
    "does not reference the %s collection in any client source file",
    (collection) => {
      for (const file of sourceFiles) {
        const content = readFileSync(file, "utf-8");
        expect(
          content.includes(collection),
          `${file} references ${collection} — platform credential/email-sync data must remain server-confirmed`,
        ).toBe(false);
      }
    },
  );

  it("does not putLocalRecord or writeQuerySnapshot with a secret-bearing field", () => {
    for (const file of sourceFiles) {
      const content = readFileSync(file, "utf-8");
      for (const pattern of FORBIDDEN_FIELD_PATTERNS) {
        expect(
          pattern.test(content),
          `${file} matched ${String(pattern)} — secrets must not be persisted to local-first storage`,
        ).toBe(false);
      }
    }
  });

  it("does not expose a client storage helper that claims external sync success", () => {
    const forbiddenHelperNames = [
      "markPlatformSyncComplete",
      "completePlatformSync",
      "finalizeGmailSync",
      "confirmExternalSync",
      "submitPlatformCredential",
    ];
    for (const file of sourceFiles) {
      const content = readFileSync(file, "utf-8");
      for (const name of forbiddenHelperNames) {
        expect(
          content.includes(`export function ${name}`) ||
            content.includes(`export const ${name}`) ||
            content.includes(`export async function ${name}`),
          `${file} exports ${name} — external sync completion must remain server-confirmed`,
        ).toBe(false);
      }
    }
  });
});
