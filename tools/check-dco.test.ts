import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = resolve("tools/check-dco.sh");
let repo: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.org", ...args], {
    cwd: repo,
    encoding: "utf8",
  }).trim();
const commit = (message: string) => {
  git("commit", "--allow-empty", "-q", "-m", message);
  return git("rev-parse", "HEAD");
};
const checkDco = (range: string) => spawnSync("sh", [script, range], { cwd: repo, encoding: "utf8" });

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "dco-"));
  git("init", "-q", "-b", "main");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("check-dco.sh", () => {
  it("passes when every commit in the range is signed off", () => {
    const base = commit("Root\n\nSigned-off-by: Ada <ada@example.org>");
    commit("Add a feature\n\nSigned-off-by: Ada <ada@example.org>\nCo-Authored-By: Bot <bot@example.org>");

    expect(checkDco(`${base}..HEAD`).status).toBe(0);
    expect(checkDco("HEAD").status).toBe(0);
  });

  it("fails and names the commit that has no Signed-off-by line", () => {
    const base = commit("Root\n\nSigned-off-by: Ada <ada@example.org>");
    commit("Forgot the sign-off");
    commit("Signed off\n\nSigned-off-by: Ada <ada@example.org>");

    const result = checkDco(`${base}..HEAD`);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Forgot the sign-off");
    expect(result.stdout).not.toContain("Signed off");
  });

  it("does not accept a sign-off mentioned in passing or without an email", () => {
    const base = commit("Root\n\nSigned-off-by: Ada <ada@example.org>");
    commit("Explain that Signed-off-by: is required");
    commit("Bare name\n\nSigned-off-by: Ada");

    expect(checkDco(`${base}..HEAD`).stdout.match(/::error::/g)).toHaveLength(2);
  });

  it("skips merge commits, which the merge button creates without a sign-off", () => {
    const base = commit("Root\n\nSigned-off-by: Ada <ada@example.org>");
    git("checkout", "-q", "-b", "topic");
    commit("Topic work\n\nSigned-off-by: Ada <ada@example.org>");
    git("checkout", "-q", "main");
    commit("Main work\n\nSigned-off-by: Ada <ada@example.org>");
    git("merge", "-q", "--no-ff", "-m", "Merge topic", "topic");

    expect(checkDco(`${base}..HEAD`).status).toBe(0);
  });
});
