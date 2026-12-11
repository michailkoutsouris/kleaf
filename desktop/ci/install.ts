// Installing the release packages offline, launching them, installing over an older version,
// the test build, and uninstalling: the spike's install-over, install, test-build and uninstall.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { fuseProblems, makeTestBuild } from "../fuses";
import { APP_NAME, packagedApp } from "../layout.mjs";
import { SHELL_ENV } from "../env";
import { SETTINGS_FILE_NAME } from "../settings";
import { offlineChecked } from "./offline";
import { recordMeasurements as record } from "./measurements";
import { KEPT, platform, RELEASE, run, sudo, tempDir, waitFor, windowsLaunchCheck } from "./steps";

/** Where each package installs the app. */
const MAC_APP = `/Applications/${packagedApp("darwin")}`;
const MAC_EXE = `${MAC_APP}/Contents/MacOS/${APP_NAME}`;
export const LINUX_ROOT = `/opt/${APP_NAME}`;
const LINUX_EXE = `${LINUX_ROOT}/${APP_NAME}`;
/** Where the NSIS installer puts the app's executable, once it is there. */
const windowsExe = () => {
  const local = process.env.LOCALAPPDATA!;
  return [join(local, "Programs"), process.env.ProgramFiles!, process.env["ProgramFiles(x86)"] ?? ""]
    .map((dir) => join(dir, APP_NAME, packagedApp("win32")))
    .find(existsSync);
};

// ── "Open in kleaf" for business file folders (story 18) ────────────────

/**
 * What opens a .kleaf folder in the app on this OS, or null when nothing does:
 * the command of Explorer's verb on Windows, the desktop entry's MimeType on Linux.
 */
function openAction(): string | null {
  if (platform === "win32") {
    const query = spawnSync("reg", ["query", `HKCR\\Directory\\shell\\${APP_NAME}.Open\\command`, "/ve"], { encoding: "utf8" });
    return query.status === 0 ? (query.stdout.match(/REG_SZ\s+(.+)/)?.[1].trim() ?? "") : null;
  }
  const entry = `/usr/share/applications/${APP_NAME}.desktop`;
  const types = existsSync(entry) ? readFileSync(entry, "utf8").match(/^MimeType=(.*)$/m)?.[1] : undefined;
  return types?.split(";").includes("inode/directory") ? `${entry}: MimeType=${types}` : null;
}

/** Fails unless "Open in kleaf" is registered (`present`) or gone; returns what is registered. */
function expectOpenAction(label: string, present: boolean) {
  const action = openAction();
  if ((action !== null) !== present) {
    throw new Error(`${label}: "Open in kleaf" is ${action === null ? "not registered" : `still registered: ${action}`}`);
  }
  return action;
}

/** Uninstalls the kept package and checks that "Open in kleaf" went with it. */
export async function uninstall() {
  if (platform === "darwin") return; // a dragged-in app has no uninstaller
  const exe = await readFile(KEPT, "utf8");
  if (platform === "win32") {
    // The NSIS uninstaller copies itself to the temp folder and runs from there, so wait for its work.
    spawnSync(join(dirname(exe), `Uninstall ${APP_NAME}.exe`), ["/S"]);
    await waitFor(() => openAction() === null);
  } else {
    sudo(["dpkg", "-r", APP_NAME]);
  }
  expectOpenAction(platform === "win32" ? "nsis uninstall" : "deb uninstall", false);
  await record({ openActionAfterUninstall: null });
}

// ── install and launch each package offline ─────────────────────────────────

/** The release executable inside an installed or unpacked app, as fuses.ts takes it. */
const fuseTarget = (exe: string) => (platform === "darwin" ? exe.replace(/\/Contents\/MacOS\/[^/]+$/, "") : exe);

/**
 * Launches the release `exe` (no inspector) offline; it must still run after 20 s and have created
 * its user data. The update check is on, as on a first launch, unless `updates` is false.
 */
async function smoke(exe: string, label: string, { updates = true } = {}) {
  const userData = tempDir("smoke");
  if (!updates) writeFileSync(join(userData, SETTINGS_FILE_NAME), JSON.stringify({ updateCheck: false }));
  const launcher = join(userData, "..", `${APP_NAME}-smoke-${Date.now()}.${platform === "win32" ? "cmd" : "sh"}`);
  // The launcher runs the app, waits, checks it is alive, then ends it.
  if (platform === "win32") {
    windowsLaunchCheck(launcher, { before: [`set ${SHELL_ENV.userDataDir}=${userData}`, `start "" "${exe}"`], image: basename(exe, ".exe"), seconds: 20 });
  } else {
    writeFileSync(
      launcher,
      `#!/bin/sh\nexport ${SHELL_ENV.userDataDir}='${userData}'\n'${exe}' &\nPID=$!\nsleep 20\nkill -0 $PID || exit 3\nkill $PID\nsleep 2\nkill -9 $PID 2>/dev/null\nexit 0\n`,
      { mode: 0o755 },
    );
  }
  await offlineChecked(platform === "win32" ? [launcher] : ["sh", launcher], `launch ${label}${updates ? "" : ", update check off"}`, {
    app: exe,
    updates,
  });
  if (readdirSync(userData).length <= (updates ? 0 : 1)) throw new Error(`${label}: the app created no user data; it did not start`);
  console.log(`${label}: launched offline`);
}

export async function checkFuses(app: string, label: string, options?: { testBuild?: boolean }) {
  const problems = await fuseProblems(app, options);
  if (problems.length) throw new Error(`${label}: ${problems.join("; ")}`);
}
const checkInstalledFuses = (exe: string, label: string) => checkFuses(fuseTarget(exe), label);

/** Runs an installer step with the network disconnected (and checks that it reached for nothing). */
const installOffline = (label: string, command: string[], { blocked }: { blocked?: string } = {}) =>
  offlineChecked(command, `install ${label}`, { app: blocked ?? command[0] });

function releasePackages() {
  const packages = readdirSync(RELEASE).filter((name) => /\.(dmg|exe|AppImage|deb|rpm)$/.test(name));
  if (packages.length === 0) throw new Error(`No packages in ${RELEASE}`);
  return packages;
}

/** The release package with extension `ext`. */
export const find = (ext: string) => {
  const name = releasePackages().find((p) => p.endsWith(ext));
  if (!name) throw new Error(`No ${ext} package was built`);
  return join(process.cwd(), RELEASE, name);
};

/** Copies the app out of the dmg into Applications, replacing an installed one when `replace`. */
async function installDmg(label: string, { replace = false } = {}) {
  const mount = tempDir("dmg");
  const remove = replace ? `rm -rf '${MAC_APP}' && ` : "";
  await installOffline(label, [
    "sh",
    "-c",
    `hdiutil attach -nobrowse -readonly -mountpoint '${mount}' '${find(".dmg")}' && ${remove}cp -R '${mount}/${packagedApp("darwin")}' /Applications/ && hdiutil detach '${mount}'`,
  ]);
  return MAC_EXE;
}

/** Runs the NSIS installer silently; returns the installed executable once `done` says its files are in place. */
async function installNsis(label: string, done: (exe: string) => boolean) {
  const nsis = find(".exe");
  // cmd's start /wait: the installer is a GUI program, which cmd would not wait for.
  await installOffline(label, ["start", "/wait", '""', `"${nsis}"`, "/S"], { blocked: nsis });
  // The NSIS installer may return before its files are all in place.
  await waitFor(() => {
    const exe = windowsExe();
    return Boolean(exe && done(exe));
  });
  return windowsExe() ?? "";
}

/**
 * The update metadata electron-updater reads from GitHub Releases (ADR-0004): this target's
 * latest*.yml names its update package (the zip on macOS, the NSIS installer on Windows, the
 * AppImage, deb and rpm on Linux) with the package's SHA-512.
 */
function checkUpdateMetadata() {
  const name = { darwin: "latest-mac.yml", win32: "latest.yml" }[platform as "darwin"] ?? `latest-linux${process.arch === "x64" ? "" : `-${process.arch}`}.yml`;
  const path = join(RELEASE, name);
  if (!existsSync(path)) throw new Error(`electron-builder wrote no update metadata (${name})`);
  const text = readFileSync(path, "utf8");
  const files = [...text.matchAll(/^ {2}- url: (.+)\n {4}sha512: (\S+)$/gm)].map(([, url, sha512]) => ({ url, sha512 }));
  const wanted = { darwin: [".zip"], win32: [".exe"] }[platform as "darwin"] ?? [".AppImage", ".deb", ".rpm"];
  for (const ext of wanted) {
    const file = files.find(({ url }) => url.endsWith(ext));
    if (!file) throw new Error(`${name} names no ${ext} update package`);
    const sha512 = createHash("sha512").update(readFileSync(join(RELEASE, file.url))).digest("base64");
    if (sha512 !== file.sha512) throw new Error(`${name}: the SHA-512 of ${file.url} does not match`);
  }
  return { [name]: files.map(({ url }) => url) };
}

/** Installs, checks and launches one package type; what it installed, and the "Open in kleaf" it registered. */
async function installThenLaunch(label: string, exe: string, { open = false, updateCheckOff = false } = {}) {
  const action = open ? expectOpenAction(label, true) : undefined;
  await checkInstalledFuses(exe, label);
  await smoke(exe, label);
  if (updateCheckOff) await smoke(exe, label, { updates: false });
  return action;
}

export async function install() {
  const packages = releasePackages();
  await record({ updateMetadata: checkUpdateMetadata() });
  await record({ installers: Object.fromEntries(packages.map((name) => [name, statSync(join(RELEASE, name)).size])) });
  const installed: Record<string, string> = {};
  const openActions: Record<string, string | null | undefined> = {};
  let kept: string;

  if (platform === "darwin") {
    kept = installed.dmg = await installDmg("dmg");
    // LaunchServices learns the app's file type, as when the person opens it the first time.
    run("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ["-f", MAC_APP]);
    await installThenLaunch("dmg", kept, { updateCheckOff: true });
  } else if (platform === "win32") {
    kept = installed.nsis = await installNsis("nsis", () => true);
    if (!kept) throw new Error(`The NSIS installer installed no ${packagedApp("win32")}`);
    openActions.nsis = await installThenLaunch("nsis", kept, { open: true, updateCheckOff: true });
  } else {
    // The AppImage needs no install: it is made executable and run (through FUSE).
    const appimage = find(".AppImage");
    run("chmod", ["+x", appimage]);
    installed.AppImage = appimage;
    const extracted = tempDir("appimage");
    run(appimage, ["--appimage-extract"], { cwd: extracted, stdio: "ignore" });
    await checkInstalledFuses(join(extracted, "squashfs-root", APP_NAME), "AppImage");
    await smoke(appimage, "AppImage");
    await installOffline("rpm", ["sudo", "rpm", "-i", "--nodeps", "--force", find(".rpm")]);
    installed.rpm = LINUX_EXE;
    openActions.rpm = await installThenLaunch("rpm", LINUX_EXE, { open: true });
    sudo(["rpm", "-e", "--nodeps", APP_NAME]);
    expectOpenAction("rpm uninstall", false);
    await installOffline("deb", ["sudo", "dpkg", "-i", find(".deb")]);
    kept = installed.deb = LINUX_EXE;
    openActions.deb = await installThenLaunch("deb", LINUX_EXE, { open: true, updateCheckOff: true });
  }
  await record({ installedOffline: installed, openInKleaf: openActions });
  await writeFile(KEPT, kept);
  console.log(kept);
}

/**
 * Installs this build's kept package type over the older version `install`
 * left installed, the way a person updates by hand: the dmg's app replaces the
 * old one in Applications (Finder's "Replace"), the NSIS installer runs over
 * the old install, and dpkg upgrades the deb.
 */
export async function installOver() {
  let kept: string;
  if (platform === "darwin") {
    kept = await installDmg("dmg over the older version", { replace: true });
  } else if (platform === "win32") {
    const older = (await readFile(KEPT, "utf8")).trim();
    if (!existsSync(older)) throw new Error("The recorded older executable is missing");
    const before = statSync(older).mtimeMs;
    const changed = (exe: string) => statSync(exe).mtimeMs !== before;
    kept = await installNsis("nsis over the older version", changed);
    if (!kept || !changed(kept)) throw new Error(`The NSIS installer did not install the new ${packagedApp("win32")}`);
  } else {
    await installOffline("deb over the older version", ["sudo", "dpkg", "-i", find(".deb")]);
    kept = LINUX_EXE;
  }
  await checkInstalledFuses(kept, "installed over the older version");
  await record({ installedOver: kept });
  await writeFile(KEPT, kept);
  console.log(kept);
}

/** Turns the kept install into the test build (inspector on). */
export async function testBuild() {
  const exe = await readFile(KEPT, "utf8");
  const app = fuseTarget(exe);
  // A package's files belong to root on Linux.
  if (platform === "linux") sudo(["env", `PATH=${process.env.PATH}`, "bun", "desktop/fuses.ts", "test-build", app]);
  else await makeTestBuild(app);
  await checkFuses(app, "test build", { testBuild: true });
  console.log(exe);
}
