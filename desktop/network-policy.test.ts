// The update host is the one network destination (ADR-0004): which addresses
// electron-updater's session may reach. The session block itself is covered on
// the running app by desktop/e2e/offline.spec.ts and updates.spec.ts.
import { describe, expect, it } from "vitest";

import { isUpdateRequest, testFeed } from "./network-policy";

describe("the update host's endpoints", () => {
  it.each([
    "https://github.com/michailkoutsouris/lm-korvin/releases.atom",
    "https://github.com/michailkoutsouris/lm-korvin/releases/latest",
    "https://github.com/michailkoutsouris/lm-korvin/releases/download/v1.2.0/latest-mac.yml",
    "https://github.com/michailkoutsouris/lm-korvin/releases/download/v1.2.0/LM-Korvin-1.2.0-win-x64.exe.blockmap",
    // GitHub answers a release download with a redirect to its asset storage.
    "https://release-assets.githubusercontent.com/github-production-release-asset/1234/abcd?sp=r&sv=2018",
    "https://objects.githubusercontent.com/github-production-release-asset-2e65be/1234/abcd?X-Amz-Algorithm=x",
  ])("allows %s", (url) => {
    expect(isUpdateRequest(url)).toBe(true);
  });

  it.each([
    "https://github.com/michailkoutsouris/lm-korvin/issues/new", // the project, but not its releases
    "https://github.com/michailkoutsouris/lm-korvin/releases-evil",
    "https://github.com/michailkoutsouris/lm-korvin/releases/../../other/releases/latest",
    "https://github.com/someone-else/lm-korvin/releases/latest",
    "http://github.com/michailkoutsouris/lm-korvin/releases.atom", // not encrypted
    "https://github.com:8443/michailkoutsouris/lm-korvin/releases.atom",
    "https://user@github.com/michailkoutsouris/lm-korvin/releases.atom",
    "https://api.github.com/repos/michailkoutsouris/lm-korvin/releases/latest",
    "https://github.com.evil.example/michailkoutsouris/lm-korvin/releases.atom",
    "https://release-assets.githubusercontent.com/some-other-bucket/1234",
    "https://raw.githubusercontent.com/michailkoutsouris/lm-korvin/main/package.json",
    "https://example.com/",
    "app://korvin/api/rpc/customers.listCustomers",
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

describe("a test's release feed (KORVIN_UPDATE_FEED)", () => {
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
