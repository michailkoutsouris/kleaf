import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import config, { windowsTargets } from "./electron-builder.config";

describe("the installers electron-builder writes", () => {
  it("are NSIS and, built on Windows, the Microsoft Store's package: never an MSI", () => {
    expect(windowsTargets("win32")).toEqual(["nsis", "appx"]);
    expect(windowsTargets("darwin")).toEqual(["nsis"]);
    expect(config.win?.target).toEqual(windowsTargets());
    expect(Object.keys(config).filter((key) => /msi/i.test(key))).toEqual([]);
  });

  it("name no publisher for Windows updates: an unsigned installer never updates itself (updates.ts)", () => {
    expect(config.win).not.toHaveProperty("signtoolOptions");
  });

  it("give the Store's package the app's languages and every tile image it shows", () => {
    expect(config.appx?.languages).toEqual(["en-US", "el-GR", "de-DE", "fr-FR", "es-ES", "it-IT"]);
    expect(config.appx?.publisher).toMatch(/^CN=/);
    for (const image of ["StoreLogo.png", "Square150x150Logo.png", "Square44x44Logo.png", "Wide310x150Logo.png"]) {
      expect(existsSync(`desktop/resources/appx/${image}`), image).toBe(true);
    }
  });

  it("give macOS its own icon, with Apple's padding", () => {
    const icon = config.mac?.icon;
    expect(icon).toBeTruthy();
    expect(icon).not.toBe("icon.png"); // the Windows and Linux icon has no padding
    expect(existsSync(join(config.directories!.buildResources!, icon!))).toBe(true);
  });

  it("keep the NSIS installer's Open in kleaf verb for .kleaf folders (story 18)", () => {
    expect(config.nsis?.include).toBe("desktop/resources/installer.nsh");
    const nsh = readFileSync(config.nsis!.include as string, "utf8");
    expect(nsh).toContain('"Software\\Classes\\Directory\\shell\\kleaf.Open" "AppliesTo" \'System.FileName:"*.kleaf"\'');
    expect(nsh).toMatch(/!macro customUnInstall\s+DeleteRegKey SHELL_CONTEXT "Software\\Classes\\Directory\\shell\\kleaf.Open"/);
  });
});
