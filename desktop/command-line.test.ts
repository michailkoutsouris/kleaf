import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { businessFileArgument, isBusinessFile } from "./command-line";

describe("a business file's path on the command line", () => {
  it("is the first argument after the executable, past Chromium's switches", () => {
    const argv = ["/opt/kleaf/kleaf", "--inspect=0", "--no-sandbox", "/home/eleni/Shop.kleaf"];
    expect(businessFileArgument(argv, { defaultApp: false, cwd: "/" })).toBe("/home/eleni/Shop.kleaf");
  });

  it("comes after the app's script when run from source", () => {
    const argv = ["/repo/node_modules/electron/dist/electron", "--inspect=0", "/repo/desktop/build/main.cjs", "/data/Shop.kleaf"];
    expect(businessFileArgument(argv, { defaultApp: true, cwd: "/" })).toBe("/data/Shop.kleaf");
  });

  it("is resolved against the working directory it was given in", () => {
    expect(businessFileArgument(["kleaf", "Shop.kleaf"], { defaultApp: false, cwd: "/home/eleni" })).toBe(
      "/home/eleni/Shop.kleaf",
    );
  });

  it("may be a file URL, as a Linux file manager passes it", () => {
    const argv = ["kleaf", "file:///home/eleni/My%20Shop.kleaf"];
    expect(businessFileArgument(argv, { defaultApp: false, cwd: "/" })).toBe("/home/eleni/My Shop.kleaf");
  });

  // Regression (the ticket/68 merge): the value "de_DE" was taken for a business file, so a
  // start with a macOS locale argument showed "This is not a business file" and no window.
  it("is not the value of a macOS user default, which follows its single-dash key", () => {
    const argv = ["electron", "--inspect=0", "/repo/desktop/build/main.cjs", "-AppleLocale", "de_DE", "-AppleLanguages", "(de-DE)"];
    expect(businessFileArgument(argv, { defaultApp: true, cwd: "/" })).toBeNull();
    expect(businessFileArgument([...argv, "/data/Shop.kleaf"], { defaultApp: true, cwd: "/" })).toBe("/data/Shop.kleaf");
  });

  it("is absent when only the app (and its switches) was started", () => {
    expect(businessFileArgument(["kleaf"], { defaultApp: false, cwd: "/" })).toBeNull();
    expect(businessFileArgument(["kleaf", "--no-sandbox"], { defaultApp: false, cwd: "/" })).toBeNull();
    expect(businessFileArgument(["electron", "/repo/desktop/build/main.cjs"], { defaultApp: true, cwd: "/" })).toBeNull();
  });
});

describe("whether a folder is a business file", () => {
  let dir: string;
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("is decided by its key envelope, whatever the folder is called", async () => {
    dir = await mkdtemp(join(tmpdir(), "kleaf-command-line-"));
    await mkdir(join(dir, "Shop.kleaf"));
    await writeFile(join(dir, "Shop.kleaf", "key-envelope.json"), "{}");
    await mkdir(join(dir, "Holiday photos"));
    await mkdir(join(dir, "Empty.kleaf"));

    expect(isBusinessFile(join(dir, "Shop.kleaf"))).toBe(true);
    expect(isBusinessFile(join(dir, "Holiday photos"))).toBe(false);
    expect(isBusinessFile(join(dir, "Empty.kleaf"))).toBe(false);
    expect(isBusinessFile(join(dir, "Missing.kleaf"))).toBe(false);
  });
});
