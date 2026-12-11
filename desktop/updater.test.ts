// updater.ts and electron-builder.config.ts lean on a few internals of
// electron-updater and electron-builder. These packages are pinned to exact
// versions, and these checks fail when an upgrade moves what is relied on.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const installed = (name: string) => JSON.parse(readFileSync(`node_modules/${name}/package.json`, "utf8")).version;
const source = (file: string) => readFileSync(`node_modules/electron-updater/out/${file}`, "utf8");

describe("the third-party internals the shell relies on", () => {
  it.each(["electron", "electron-builder", "electron-updater", "@electron/fuses"])("pins %s to the exact version installed", (name) => {
    const pinned = manifest.dependencies[name] ?? manifest.devDependencies[name];
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
    expect(installed(name)).toBe(pinned);
  });

  it("finds electron-updater's deb and rpm installers and its request factory where updater.ts replaces them", () => {
    expect(source("DebUpdater.d.ts")).toMatch(/static installWithCommandRunner\(packageManager: [^,]+, installerPath: string, commandRunner: \(commandWithArgs: string\[\]\) => void/);
    expect(source("RpmUpdater.d.ts")).toMatch(/static installWithCommandRunner\(packageManager: [^,]+, installerPath: string, commandRunner: \(commandWithArgs: string\[\]\) => void/);
    expect(source("AppUpdater.js")).toContain("this.httpExecutor = new electronHttpExecutor_1.ElectronHttpExecutor(");
    expect(source("electronHttpExecutor.d.ts")).toContain("createRequest(options: any, callback: (response: any) => void): Electron.ClientRequest;");
  });
});
