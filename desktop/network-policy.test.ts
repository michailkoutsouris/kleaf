// The update host is the one network destination (ADR-0004): which addresses
// electron-updater's session may reach. The session block itself is covered on
// the running app by desktop/e2e/offline.spec.ts and updates.spec.ts.
import type { Session } from "electron";
import { describe, expect, it, vi } from "vitest";

import { applyNetworkPolicy, isUpdateRequest, testFeed } from "./network-policy";

describe("the update host's endpoints", () => {
  it.each([
    "https://github.com/michailkoutsouris/kleaf/releases.atom",
    "https://github.com/michailkoutsouris/kleaf/releases/latest",
    "https://github.com/michailkoutsouris/kleaf/releases/download/v1.2.0/latest-mac.yml",
    "https://github.com/michailkoutsouris/kleaf/releases/download/v1.2.0/kleaf-1.2.0-win-x64.exe.blockmap",
    // GitHub answers a release download with a redirect to its asset storage.
    "https://release-assets.githubusercontent.com/github-production-release-asset/1234/abcd?sp=r&sv=2018",
    "https://objects.githubusercontent.com/github-production-release-asset-2e65be/1234/abcd?X-Amz-Algorithm=x",
  ])("allows %s", (url) => {
    expect(isUpdateRequest(url)).toBe(true);
  });

  it.each([
    "https://github.com/michailkoutsouris/kleaf/issues/new", // the project, but not its releases
    "https://github.com/michailkoutsouris/kleaf/releases-evil",
    "https://github.com/michailkoutsouris/kleaf/releases/../../other/releases/latest",
    "https://github.com/someone-else/kleaf/releases/latest",
    "http://github.com/michailkoutsouris/kleaf/releases.atom", // not encrypted
    "https://github.com:8443/michailkoutsouris/kleaf/releases.atom",
    "https://user@github.com/michailkoutsouris/kleaf/releases.atom",
    "https://api.github.com/repos/michailkoutsouris/kleaf/releases/latest",
    "https://github.com.evil.example/michailkoutsouris/kleaf/releases.atom",
    "https://release-assets.githubusercontent.com/some-other-bucket/1234",
    "https://raw.githubusercontent.com/michailkoutsouris/kleaf/main/package.json",
    "https://example.com/",
    "app://kleaf/api/rpc/customers.listCustomers",
    "not a url",
  ])("refuses %s", (url) => {
    expect(isUpdateRequest(url)).toBe(false);
  });

  it("allows a test's local fake release feed, and nothing else beside the update host", () => {
    const feed = "http://127.0.0.1:43123/feed/";
    expect(isUpdateRequest("http://127.0.0.1:43123/feed/latest-mac.yml", feed)).toBe(true);
    expect(isUpdateRequest("http://127.0.0.1:43123/other/latest.yml", feed)).toBe(false);
    expect(isUpdateRequest("https://example.com/latest.yml", feed)).toBe(false);
  });
});

describe("a test's release feed (KLEAF_UPDATE_FEED)", () => {
  it.each(["http://127.0.0.1:43123/", "http://localhost:9000/feed/", "http://[::1]:9000/"])("may be on this computer: %s", (url) => {
    expect(testFeed(url)).toBe(url);
  });

  it.each(["https://example.com/", "http://10.0.0.5:9000/", "http://127.0.0.1.evil.example:80/", "file:///tmp/feed/", ""])(
    "is ignored anywhere else: %s",
    (url) => {
      expect(testFeed(url)).toBeNull();
    },
  );
});

describe("a window's permissions", () => {
  const ORIGIN = "app://kleaf";
  // What the policy answers to `permission` asked from `requestingUrl` with `details`.
  const answer = (permission: string, details: Record<string, unknown>) => {
    let handler: (contents: unknown, permission: string, callback: (granted: boolean) => void, details: unknown) => void = () => {};
    const session = {
      webRequest: { onBeforeRequest: vi.fn() },
      setPermissionRequestHandler: (fn: typeof handler) => (handler = fn),
      setPermissionCheckHandler: vi.fn(),
      setDevicePermissionHandler: vi.fn(),
      setSpellCheckerEnabled: vi.fn(),
      setSpellCheckerLanguages: vi.fn(),
      setSpellCheckerDictionaryDownloadURL: vi.fn(),
    } as unknown as Session;
    applyNetworkPolicy(session, { origin: ORIGIN, files: "file:///app/dist/" });
    let granted: boolean | undefined;
    handler(null, permission, (value) => (granted = value), { requestingUrl: `${ORIGIN}/operations/customers`, ...details });
    return granted;
  };

  it("hands a contact's email or phone link to the person's own app", () => {
    expect(answer("openExternal", { externalURL: "mailto:maria@example.test" })).toBe(true);
    expect(answer("openExternal", { externalURL: "tel:+302101234567" })).toBe(true);
  });

  it("opens nothing else outside the app", () => {
    expect(answer("openExternal", { externalURL: "https://example.com/" })).toBe(false);
    expect(answer("openExternal", { externalURL: "mailto:maria@example.test", requestingUrl: "https://example.com/" })).toBe(false);
    expect(answer("notifications", {})).toBe(false);
  });
});
