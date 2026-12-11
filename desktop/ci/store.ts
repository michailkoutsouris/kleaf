// The Microsoft Store's package, on Windows: the spike's store command.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";

import { APP_NAME, bridgeFile, packagedApp, STORE } from "../layout.mjs";
import { checkFuses } from "./install";
import { recordMeasurements as record } from "./measurements";
import { offlineChecked } from "./offline";
import { ps, RELEASE, run, tempDir, windowsLaunchCheck } from "./steps";

/**
 * Registers the Store's package from its unpacked files (the Store signs it, so this one
 * carries no signature Add-AppxPackage would accept), checks the identity the Store reads, and
 * launches it with the network blocked. It must run with its package identity, which shows in
 * where Windows keeps its user data, and attempt nothing outbound: the Store updates it.
 */
export async function store() {
  const file = readdirSync(RELEASE).find((name) => name.endsWith(".appx"));
  if (!file) throw new Error(`No Microsoft Store package in ${RELEASE}`);
  // The full path: the firewall refuses a rule on the short (RUNNER~1) form of the temp folder.
  const layout = realpathSync.native(tempDir("store"));
  const makeappx = ps(
    `(Get-ChildItem "\${env:ProgramFiles(x86)}\\Windows Kits\\10\\bin" -Recurse -Filter makeappx.exe | Where-Object FullName -match '\\\\x64\\\\' | Sort-Object FullName | Select-Object -Last 1).FullName`,
  ).trim();
  if (!makeappx) throw new Error("No makeappx.exe in the Windows SDK");
  run(makeappx, ["unpack", "/o", "/p", join(process.cwd(), RELEASE, file), "/d", layout], { stdio: "ignore" });

  const manifest = readFileSync(join(layout, "AppxManifest.xml"), "utf8");
  const attribute = (name: string) => manifest.match(new RegExp(`<Identity[^>]*\\s${name}="([^"]+)"`))?.[1] ?? "";
  const identity = { name: attribute("Name"), publisher: attribute("Publisher"), version: attribute("Version"), architecture: attribute("ProcessorArchitecture") };
  if (identity.architecture !== process.arch) throw new Error(`The Store package is for ${identity.architecture}, not ${process.arch}`);
  if (!/^\d+\.\d+\.\d+\.0$/.test(identity.version)) throw new Error(`The Store takes a version ending in .0, not ${identity.version}`);
  const exe = join(layout, "app", packagedApp("win32"));
  if (!existsSync(exe)) throw new Error(`The Store package holds no app\\${packagedApp("win32")}`);
  await checkFuses(exe, "Store package");

  // Developer mode lets Windows register a package from its files.
  ps(`reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AppModelUnlock" /t REG_DWORD /f /v AllowDevelopmentWithoutDevLicense /d 1 | Out-Null
    Add-AppxPackage -Register '${join(layout, "AppxManifest.xml")}'`);
  const registered = JSON.parse(ps(`Get-AppxPackage -Name '${identity.name}' | Select-Object PackageFamilyName, PackageFullName | ConvertTo-Json`)) as {
    PackageFamilyName: string;
    PackageFullName: string;
  };
  // Windows derives the family name from the identity name and the publisher: a typing mistake in either shows here.
  if (registered.PackageFamilyName !== STORE.family) {
    throw new Error(`The Store package registered as ${registered.PackageFamilyName}, and Partner Center reserved ${STORE.family}`);
  }
  // A packaged app's files under AppData are kept in the package's own folder.
  const userData = join(process.env.LOCALAPPDATA!, "Packages", registered.PackageFamilyName, "LocalCache", "Roaming", APP_NAME);
  const launcher = join(layout, "..", `${APP_NAME}-store-${Date.now()}.cmd`);
  windowsLaunchCheck(launcher, { start: `Start-Process 'shell:AppsFolder\\${registered.PackageFamilyName}!${STORE.applicationId}'; `, image: APP_NAME, seconds: 25 });
  const bridgeName = bridgeFile("win32");
  try {
    // The bridge by its command, as an agent's client starts it: with no app to reach it still answers.
    const bridge = join(process.env.LOCALAPPDATA!, "Microsoft", "WindowsApps", bridgeName);
    const answer = execFileSync(bridge, [], { input: '{"jsonrpc":"2.0","id":7,"method":"ping"}\n', encoding: "utf8", timeout: 30_000 });
    if (answer.trim() !== '{"jsonrpc":"2.0","id":7,"result":{}}') throw new Error(`The Store package's ${bridgeName} command answered: ${answer}`);
    await offlineChecked([launcher], "launch the Microsoft Store package", { app: exe });
    if (!existsSync(userData) || readdirSync(userData).length === 0) {
      throw new Error(`The Store package kept no user data in ${userData}: it did not run as a packaged app`);
    }
  } finally {
    ps(`Remove-AppxPackage -Package '${registered.PackageFullName}'`);
  }
  await record({ storePackage: { file, bytes: statSync(join(RELEASE, file)).size, ...identity, family: registered.PackageFamilyName, userData } });
  console.log(`Microsoft Store package: registered as ${registered.PackageFamilyName}, launched offline with no outbound attempt, and its ${bridgeName} command answers`);
}
