// The packaged-app spike's CI steps (#12), on the runner's own OS and arch:
//
//   bun desktop/ci/spike.ts install     checks the update metadata, installs every package in
//                                       desktop/build/release with the network disconnected, checks
//                                       the installed release fuses, launches each one offline (the
//                                       kept one also with the update check off), and keeps one
//                                       installed; records installer sizes; prints the kept
//                                       executable (for KORVIN_APP)
//   bun desktop/ci/spike.ts install-over
//                                       installs this build's kept package type over an installed
//                                       older version with the network disconnected, as a person
//                                       updating by hand would; prints the executable (for KORVIN_APP)
//   bun desktop/ci/spike.ts test-build  turns the kept install into the test build (inspector on)
//   bun desktop/ci/spike.ts offline -- <command...>
//                                       runs <command> with all outbound traffic blocked and
//                                       monitored, after proving the monitor sees a control attempt;
//                                       fails on any outbound attempt (the suite runs with the update
//                                       check off, or against a fake release feed on loopback)
//   bun desktop/ci/spike.ts glibc       records the minimum glibc of Electron and of the SQLite module
//   bun desktop/ci/spike.ts uninstall   uninstalls the kept package (Windows, Linux) and checks that
//                                       "Open in kleaf" went with it
//   bun desktop/ci/spike.ts store       Windows: registers the Microsoft Store's package, checks its
//                                       identity, and launches it offline: it must run as a packaged
//                                       app and make no outbound attempt (the Store updates it)
//
// Blocking and monitoring per OS: Linux runs the command in its own network namespace whose only
// route leads into a dummy interface, captured with tcpdump; macOS traces every connect() of the
// app's processes with DTrace (monitored only, see offline()); Windows blocks the app's executable
// in the firewall and reads the audited blocked connections and the DNS client's queries.
//
// The update host is the one destination allowed (ADR-0004): a launch with the update check on
// may reach for it (egress.ts tells those attempts apart) and fails on any other destination;
// with the update check off, a launch must make no outbound attempt at all.
import { execFileSync, spawn, spawnSync, type SpawnSyncOptions } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { fuseProblems, makeTestBuild } from "../fuses";
import { isRouteProbe, updateHostAddresses, updateHostAttempts } from "./egress";
import { MEASUREMENTS, recordMeasurements as record } from "./measurements";

const RELEASE = "desktop/build/release";
const platform = process.platform;
const target = `${platform}-${process.arch}`;
const KEPT = join(MEASUREMENTS, `installed-${target}.txt`);

const run = (command: string, args: string[], options: SpawnSyncOptions = {}) => {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} exited with ${result.status ?? result.signal}`);
  return result;
};
const sudo = (args: string[]) => run("sudo", args);
const ps = (script: string) => execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" });


// ── offline: blocked and monitored ──────────────────────────────────────────

/**
 * Runs `command` with all outbound traffic blocked, and returns every outbound
 * attempt the monitor saw (`app` names the Windows executable to block).
 */
async function offline(
  command: string[],
  { app }: { app?: string } = {},
): Promise<{ attempts: string[]; status: number; lookups?: string[] }> {
  const dir = mkdtempSync(join(tmpdir(), "korvin-egress-"));
  if (platform === "linux") {
    // The namespace's only routes lead into korvin0, a dummy interface that drops what it is
    // given; tcpdump records every packet bar the test harness's own loopback TCP.
    const pcap = join(dir, "egress.pcap");
    const script = `set -eu
      ip link set lo up
      ip link add korvin0 type dummy
      ip addr add 10.199.0.2/24 dev korvin0
      ip -6 addr add fd00:199::2/64 dev korvin0 nodad
      ip link set korvin0 up
      ip route add default via 10.199.0.1 dev korvin0
      ip -6 route add default via fd00:199::1 dev korvin0
      tcpdump -i any -nn -U -w "$PCAP" 'not (tcp and (host 127.0.0.1 or host ::1)) and not icmp6' 2>/dev/null &
      DUMP=$!
      sleep 2
      set +e
      sudo --preserve-env -u "$SUDO_USER" env "PATH=$KORVIN_PATH" "$@"
      STATUS=$?
      sleep 1
      kill $DUMP
      wait $DUMP
      exit $STATUS`;
    const result = spawnSync("sudo", ["--preserve-env", "unshare", "--net", "bash", "-c", script, "offline", ...command], {
      stdio: "inherit",
      env: { ...process.env, PCAP: pcap, KORVIN_PATH: process.env.PATH }, // sudo resets PATH
    });
    const packets = execFileSync("tcpdump", ["-nn", "-r", pcap], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return { attempts: packets.split("\n").filter(Boolean), status: result.status ?? 1 };
  }
  if (platform === "darwin") {
    // Monitored, not blocked: Chromium's helpers cannot start their own sandbox inside a
    // sandbox-exec profile, and pf cannot tell the app's traffic from the runner's own
    // (docs/packaging-spike.md). DTrace records each connect() and addressed sendto() of
    // the watched processes, the DNS resolver's socket included, as it is made.
    const trace = join(dir, "connects.log");
    const name = app ? basename(app) : "kleaf";
    const names = (name === "curl" ? [name] : [name, `${name} Helper`])
      .map((processName) => `execname == ${JSON.stringify(processName)}`).join(" || ");
    const script = `
      BEGIN { printf("ready\\n"); }
      syscall::connect:entry, syscall::connect_nocancel:entry /${names}/ {
        this->sa = (uint8_t *) copyin(arg1, arg2 < 128 ? arg2 : 128);
        printf("%Y %s[%d] connect family=%d port=%d ip4=%d.%d.%d.%d ip6=%02x%02x:%02x%02x:%02x%02x:%02x%02x:%02x%02x:%02x%02x:%02x%02x:%02x%02x path=%s\\n",
          walltimestamp, execname, pid, this->sa[1], ((uint16_t) this->sa[2] << 8) | this->sa[3],
          this->sa[4], this->sa[5], this->sa[6], this->sa[7],
          this->sa[8], this->sa[9], this->sa[10], this->sa[11], this->sa[12], this->sa[13], this->sa[14], this->sa[15],
          this->sa[16], this->sa[17], this->sa[18], this->sa[19], this->sa[20], this->sa[21], this->sa[22], this->sa[23],
          this->sa[1] == 1 ? stringof((char *) (this->sa + 2)) : "");
      }
      syscall::sendto:entry, syscall::sendto_nocancel:entry /(${names}) && arg4 != 0/ {
        this->sa = (uint8_t *) copyin(arg4, 16);
        printf("%Y %s[%d] sendto family=%d port=%d ip4=%d.%d.%d.%d\\n", walltimestamp, execname, pid, this->sa[1],
          ((uint16_t) this->sa[2] << 8) | this->sa[3], this->sa[4], this->sa[5], this->sa[6], this->sa[7]);
      }`;
    const dtrace = spawn("sudo", ["dtrace", "-q", "-x", "switchrate=10hz", "-o", trace, "-n", script], { stdio: "inherit" });
    // DTrace prints "ready" once its probes are on; compiling them can take a while.
    for (let waited = 0; !(existsSync(trace) && readFileSync(trace, "utf8").includes("ready")); waited += 500) {
      if (dtrace.exitCode !== null || waited > 120_000) throw new Error("DTrace did not start");
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const result = spawnSync(command[0], command.slice(1), { stdio: "inherit" });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    spawnSync("sudo", ["pkill", "-INT", "-x", "dtrace"]);
    await new Promise((resolve) => dtrace.once("exit", resolve));
    // Family 32 is AF_SYSTEM, a socket to the kernel itself (the resolver sorts a host's addresses
    // through one): it reaches nothing outside the computer.
    const local = (line: string) =>
      / family=2 .*ip4=127\./.test(line) || / family=30 .*ip6=(0000:){7}0001 /.test(line) || / family=32 /.test(line) ||
      (/ family=1 /.test(line) && !/mDNSResponder/.test(line));
    const lines = readFileSync(trace, "utf8").split("\n").filter((line) => line && line !== "ready");
    await writeFile(join(MEASUREMENTS, `connects-${target}-${Date.now()}.log`), lines.join("\n"));
    return { attempts: lines.filter((line) => !local(line)), status: result.status ?? 1 };
  }
  // Windows: the firewall refuses every outbound connection of the blocked executable (all of the
  // app's processes run it), auditing records each refusal, and the DNS client logs every lookup.
  const program = app ?? command[0];
  const since = new Date().toISOString();
  ps(`Set-NetFirewallProfile -All -Enabled True
    auditpol /set /subcategory:"Filtering Platform Connection" /failure:enable | Out-Null
    wevtutil sl Microsoft-Windows-DNS-Client/Operational /e:true
    New-NetFirewallRule -DisplayName "korvin-offline" -Direction Outbound -Action Block -Program '${program}' | Out-Null`);
  // Every process id the blocked executable has during the run, and when: DNS lookups are
  // attributed by process id, which Windows soon reuses for other programs.
  const pidsFile = join(dir, "pids.txt");
  const image = basename(program, ".exe");
  const sampler = spawn("powershell", [
    "-NoProfile",
    "-Command",
    `while ($true) { $t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); Get-Process -Name '${image}' -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $t" } | Add-Content '${pidsFile}'; Start-Sleep -Milliseconds 250 }`,
  ]);
  const result = spawnSync(command[0], command.slice(1), { stdio: "inherit", shell: true });
  sampler.kill();
  await new Promise((resolve) => setTimeout(resolve, 5_000)); // the event logs are written late
  ps(`Remove-NetFirewallRule -DisplayName "korvin-offline"`);
  const seen = (existsSync(pidsFile) ? readFileSync(pidsFile, "utf8").split(/\r?\n/).filter(Boolean) : []).map((line) => {
    const [pid, at] = line.split(" ");
    return { pid, at: Number(at) };
  });
  /** Whether `pid` was the blocked executable within a second of `at`. */
  const ours = (pid: string, at: number) => seen.some((s) => s.pid === pid && Math.abs(s.at - at) <= 1_000);
  const blocked = JSON.parse(
    ps(`@(Get-WinEvent -FilterHashtable @{LogName='Security'; Id=5157; StartTime=[datetime]'${since}'} -ErrorAction SilentlyContinue |
      ForEach-Object { $x = [xml]$_.ToXml(); $d = @{}; $x.Event.EventData.Data | ForEach-Object { $d[$_.Name] = $_.'#text' }; "$($d.Application) -> $($d.DestAddress):$($d.DestPort)" }) | ConvertTo-Json`) || "[]",
  ) as string[] | string;
  const lookups = JSON.parse(
    ps(`@(Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-DNS-Client/Operational'; Id=3006; StartTime=[datetime]'${since}'} -ErrorAction SilentlyContinue |
      ForEach-Object { $x = [xml]$_.ToXml(); $q = ($x.Event.EventData.Data | Where-Object Name -eq 'QueryName').'#text';
        "$($x.Event.System.Execution.ProcessID) $(([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds()) $q" }) | ConvertTo-Json`) || "[]",
  ) as string[] | string;
  const program_ = basename(program).toLowerCase();
  const attempts = [
    // Loopback stays on the computer (a test's fake release feed); the other monitors skip it too.
    ...[blocked].flat().filter((line) => line.toLowerCase().includes(program_) && !/ -> (127\.[\d.]+|::1):\d+$/.test(line)),
    ...[lookups]
      .flat()
      .filter((line) => ours(line.split(" ")[0], Number(line.split(" ")[1])))
      .map((line) => `DNS lookup by ${image} ${line}`),
  ];
  // Every lookup the DNS client logged during the run (the runner's own too), for the record.
  return { attempts, status: result.status ?? 1, lookups: [lookups].flat() };
}

/**
 * Proves the monitor sees an outbound attempt (a host lookup and a connection), then runs
 * `command`. With `updates` (the app's update check on) attempts to the update host are allowed.
 */
async function offlineChecked(command: string[], label: string, { app, updates = false }: { app?: string; updates?: boolean } = {}) {
  const control =
    platform === "win32"
      ? await offline(["C:\\Windows\\System32\\curl.exe", "-s", "-m", "3", "http://192.0.2.1/", "http://example.com/", "||", "exit", "0"], {
          app: "C:\\Windows\\System32\\curl.exe",
        })
      : await offline(["sh", "-c", "curl -s -m 3 http://192.0.2.1/ http://example.com/; exit 0"], { app: "curl" });
  if (control.attempts.length === 0) throw new Error("The egress monitor saw nothing from the control attempt; it would miss the app's too.");
  const result = await offline(command, { app });
  const addresses = updates ? await updateHostAddresses() : new Set<string>();
  const toUpdate = updates ? updateHostAttempts(result.attempts, addresses) : [];
  const elsewhere = result.attempts.filter((attempt) => !toUpdate.includes(attempt) && !isRouteProbe(attempt));
  const file = join(MEASUREMENTS, `egress-${target}.json`);
  const runs = JSON.parse(await readFile(file, "utf8").catch(() => "{}"));
  await mkdir(MEASUREMENTS, { recursive: true });
  await writeFile(
    file,
    JSON.stringify(
      {
        ...runs,
        [label]: {
          updateCheck: updates,
          control: [...control.attempts, ...(control.lookups ?? [])],
          attempts: elsewhere,
          updateHost: toUpdate,
          lookups: result.lookups,
          status: result.status,
        },
      },
      null,
      2,
    ),
  );
  for (const attempt of toUpdate) console.log(`update host attempt (allowed): ${attempt}`);
  for (const attempt of elsewhere) console.error(`outbound attempt: ${attempt}`);
  if (elsewhere.length) throw new Error(`${label}: ${elsewhere.length} outbound attempts with the network blocked`);
  if (result.status !== 0) throw new Error(`${label} exited with ${result.status}`);
}

// ── "Open in kleaf" for business file folders (story 18) ────────────────

/**
 * What opens a .korvin folder in the app on this OS, or null when nothing does:
 * the command of Explorer's verb on Windows, the desktop entry's MimeType on Linux.
 */
function openAction(): string | null {
  if (platform === "win32") {
    const query = spawnSync("reg", ["query", "HKCR\\Directory\\shell\\LMKorvin.Open\\command", "/ve"], { encoding: "utf8" });
    return query.status === 0 ? (query.stdout.match(/REG_SZ\s+(.+)/)?.[1].trim() ?? "") : null;
  }
  const entry = "/usr/share/applications/lm-korvin.desktop";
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
async function uninstall() {
  if (platform === "darwin") return; // a dragged-in app has no uninstaller
  const exe = await readFile(KEPT, "utf8");
  if (platform === "win32") {
    // The NSIS uninstaller copies itself to the temp folder and runs from there, so wait for its work.
    spawnSync(join(dirname(exe), "Uninstall kleaf.exe"), ["/S"]);
    for (let i = 0; i < 60 && openAction() !== null; i++) await new Promise((resolve) => setTimeout(resolve, 1_000));
  } else {
    sudo(["dpkg", "-r", "lm-korvin"]);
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
  const userData = mkdtempSync(join(tmpdir(), "korvin-smoke-"));
  if (!updates) writeFileSync(join(userData, "desktop-settings.json"), JSON.stringify({ updateCheck: false }));
  const launcher = join(userData, "..", `korvin-smoke-${Date.now()}.${platform === "win32" ? "cmd" : "sh"}`);
  // The launcher runs the app, waits, checks it is alive, then ends it.
  if (platform === "win32") {
    writeFileSync(
      launcher,
      `@echo off\r\nset KORVIN_USER_DATA_DIR=${userData}\r\nstart "" "${exe}"\r\npowershell -NoProfile -Command "Start-Sleep 20; if (-not (Get-Process -Name '${basename(exe, ".exe")}' -ErrorAction SilentlyContinue)) { exit 3 }; Stop-Process -Name '${basename(exe, ".exe")}' -Force"\r\nexit /b %errorlevel%\r\n`,
    );
  } else {
    writeFileSync(
      launcher,
      `#!/bin/sh\nexport KORVIN_USER_DATA_DIR='${userData}'\n'${exe}' &\nPID=$!\nsleep 20\nkill -0 $PID || exit 3\nkill $PID\nsleep 2\nkill -9 $PID 2>/dev/null\nexit 0\n`,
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

async function checkInstalledFuses(exe: string, label: string) {
  const problems = await fuseProblems(fuseTarget(exe));
  if (problems.length) throw new Error(`${label}: ${problems.join("; ")}`);
}

/** Runs an installer step with the network disconnected (and checks that it reached for nothing). */
const installOffline = (label: string, command: string[], { blocked }: { blocked?: string } = {}) =>
  offlineChecked(command, `install ${label}`, { app: blocked ?? command[0] });

function releasePackages() {
  const packages = readdirSync(RELEASE).filter((name) => /\.(dmg|exe|AppImage|deb|rpm)$/.test(name));
  if (packages.length === 0) throw new Error(`No packages in ${RELEASE}`);
  return packages;
}

/** The release package with extension `ext`. */
const find = (ext: string) => {
  const name = releasePackages().find((p) => p.endsWith(ext));
  if (!name) throw new Error(`No ${ext} package was built`);
  return join(process.cwd(), RELEASE, name);
};

/** Where the NSIS installer puts the app's executable, once it is there. */
const windowsExe = () => {
  const local = process.env.LOCALAPPDATA!;
  return [join(local, "Programs"), process.env.ProgramFiles!, process.env["ProgramFiles(x86)"] ?? ""]
    // "LM Korvin": an install over a version from before the rename stays in that version's folder.
    .flatMap((dir) => ["lm-korvin", "kleaf", "LM Korvin"].map((folder) => join(dir, folder, "kleaf.exe")))
    .find(existsSync);
};
const LINUX_EXE = "/opt/kleaf/lm-korvin";
const MAC_APP = "/Applications/kleaf.app";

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

async function install() {
  const packages = releasePackages();
  await record({ updateMetadata: checkUpdateMetadata() });
  await record({ installers: Object.fromEntries(packages.map((name) => [name, statSync(join(RELEASE, name)).size])) });
  const installed: Record<string, string> = {};
  const openActions: Record<string, string | null> = {};
  let kept: string;

  if (platform === "darwin") {
    const mount = mkdtempSync(join(tmpdir(), "korvin-dmg-"));
    await installOffline("dmg", [
      "sh",
      "-c",
      `hdiutil attach -nobrowse -readonly -mountpoint '${mount}' '${find(".dmg")}' && cp -R '${mount}/kleaf.app' /Applications/ && hdiutil detach '${mount}'`,
    ]);
    // LaunchServices learns the app's file type, as when the person opens it the first time.
    run("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ["-f", "/Applications/kleaf.app"]);
    kept = installed.dmg = `${MAC_APP}/Contents/MacOS/kleaf`;
    await checkInstalledFuses(kept, "dmg");
    await smoke(kept, "dmg");
    await smoke(kept, "dmg", { updates: false });
  } else if (platform === "win32") {
    const where = windowsExe;
    const nsis = find(".exe");
    // cmd's start /wait: the installer is a GUI program, which cmd would not wait for.
    await installOffline("nsis", ["start", "/wait", '""', `"${nsis}"`, "/S"], { blocked: nsis });
    // The NSIS installer may return before its files are all in place.
    for (let i = 0; i < 60 && !where(); i++) await new Promise((resolve) => setTimeout(resolve, 1_000));
    kept = installed.nsis = where() ?? "";
    if (!kept) throw new Error("The NSIS installer installed no kleaf.exe");
    openActions.nsis = expectOpenAction("nsis", true);
    await checkInstalledFuses(kept, "nsis");
    await smoke(kept, "nsis");
    await smoke(kept, "nsis", { updates: false });
  } else {
    // The AppImage needs no install: it is made executable and run (through FUSE).
    const appimage = find(".AppImage");
    run("chmod", ["+x", appimage]);
    installed.AppImage = appimage;
    const extracted = mkdtempSync(join(tmpdir(), "korvin-appimage-"));
    run(appimage, ["--appimage-extract"], { cwd: extracted, stdio: "ignore" });
    await checkInstalledFuses(join(extracted, "squashfs-root", "lm-korvin"), "AppImage");
    await smoke(appimage, "AppImage");
    const exe = LINUX_EXE;
    await installOffline("rpm", ["sudo", "rpm", "-i", "--nodeps", "--force", find(".rpm")]);
    installed.rpm = exe;
    openActions.rpm = expectOpenAction("rpm", true);
    await checkInstalledFuses(exe, "rpm");
    await smoke(exe, "rpm");
    sudo(["rpm", "-e", "--nodeps", "lm-korvin"]);
    expectOpenAction("rpm uninstall", false);
    await installOffline("deb", ["sudo", "dpkg", "-i", find(".deb")]);
    kept = installed.deb = exe;
    openActions.deb = expectOpenAction("deb", true);
    await checkInstalledFuses(exe, "deb");
    await smoke(exe, "deb");
    await smoke(exe, "deb", { updates: false });
  }
  await record({ installedOffline: installed, openInLmKorvin: openActions });
  await writeFile(KEPT, kept);
  console.log(kept);
}

/**
 * Installs this build's kept package type over the older version `install`
 * left installed, the way a person updates by hand: the dmg's app replaces the
 * old one in Applications (Finder's "Replace"), the NSIS installer runs over
 * the old install, and dpkg upgrades the deb.
 */
async function installOver() {
  let kept: string;
  if (platform === "darwin") {
    const mount = mkdtempSync(join(tmpdir(), "korvin-dmg-"));
    await installOffline("dmg over the older version", [
      "sh",
      "-c",
      `hdiutil attach -nobrowse -readonly -mountpoint '${mount}' '${find(".dmg")}' && rm -rf '${MAC_APP}' && cp -R '${mount}/kleaf.app' /Applications/ && hdiutil detach '${mount}'`,
    ]);
    kept = `${MAC_APP}/Contents/MacOS/kleaf`;
  } else if (platform === "win32") {
    const older = (await readFile(KEPT, "utf8")).trim();
    if (!existsSync(older)) throw new Error("The recorded older executable is missing");
    const before = statSync(older).mtimeMs;
    const nsis = find(".exe");
    await installOffline("nsis over the older version", ["start", "/wait", '""', `"${nsis}"`, "/S"], { blocked: nsis });
    // The NSIS installer may return before the new files are all in place.
    for (let i = 0; i < 60 && !(windowsExe() && statSync(windowsExe()!).mtimeMs !== before); i++) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    kept = windowsExe() ?? "";
    if (!kept || statSync(kept).mtimeMs === before) throw new Error("The NSIS installer did not install the new kleaf.exe");
  } else {
    await installOffline("deb over the older version", ["sudo", "dpkg", "-i", find(".deb")]);
    kept = LINUX_EXE;
  }
  await checkInstalledFuses(kept, "installed over the older version");
  await record({ installedOver: kept });
  await writeFile(KEPT, kept);
  console.log(kept);
}

// ── the test build ──────────────────────────────────────────────────────────

async function testBuild() {
  const exe = await readFile(KEPT, "utf8");
  const app = fuseTarget(exe);
  // A package's files belong to root on Linux.
  if (platform === "linux") sudo(["env", `PATH=${process.env.PATH}`, "bun", "desktop/fuses.ts", "test-build", app]);
  else await makeTestBuild(app);
  const problems = await fuseProblems(app, { testBuild: true });
  if (problems.length) throw new Error(problems.join("; "));
  console.log(exe);
}

// ── the Linux glibc floor ───────────────────────────────────────────────────

/** The newest GLIBC_ and GLIBCXX_ symbol versions an ELF file needs. */
function glibcNeeds(file: string) {
  const symbols = execFileSync("objdump", ["-T", file], { encoding: "utf8", maxBuffer: 1 << 28 });
  const newest = (prefix: string) =>
    [...new Set(symbols.match(new RegExp(`${prefix}_[0-9.]+`, "g")) ?? [])]
      .map((v) => v.slice(prefix.length + 1))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .at(-1) ?? null;
  return { glibc: newest("GLIBC"), glibcxx: newest("GLIBCXX") };
}

async function glibc() {
  const root = "/opt/kleaf";
  const elf = (path: string) => readFileSync(path).subarray(0, 4).toString("latin1") === "\x7fELF";
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => statSync(path).size > 4 && elf(path));
  const addon = files.filter((path) => path.endsWith(".node"));
  const electron = files.filter((path) => !path.endsWith(".node"));
  const floor = (list: string[]) => {
    const needs = Object.fromEntries(list.map((path) => [path.slice(root.length + 1), glibcNeeds(path)]));
    const max = (key: "glibc" | "glibcxx") =>
      Object.values(needs)
        .map((n) => n[key])
        .filter(Boolean)
        .sort((a, b) => a!.localeCompare(b!, undefined, { numeric: true }))
        .at(-1) ?? null;
    return { glibc: max("glibc"), glibcxx: max("glibcxx"), files: needs };
  };
  const result = { electron: floor(electron), sqliteModule: floor(addon) };
  await record({ glibcFloor: result });
  console.log(JSON.stringify({ electron: { glibc: result.electron.glibc, glibcxx: result.electron.glibcxx }, sqliteModule: { glibc: result.sqliteModule.glibc, glibcxx: result.sqliteModule.glibcxx } }));
}

// ── the Microsoft Store's package ───────────────────────────────────────────

/**
 * Windows: registers the Store's package from its unpacked files (the Store signs it, so this one
 * carries no signature Add-AppxPackage would accept), checks the identity the Store reads, and
 * launches it with the network blocked. It must run with its package identity, which shows in
 * where Windows keeps its user data, and attempt nothing outbound: the Store updates it.
 */
/** The package family name Partner Center shows for the reserved name (Product identity). */
const STORE_FAMILY = "LM12Development.kleaf_snpbe9k8dp022";

async function store() {
  const file = readdirSync(RELEASE).find((name) => name.endsWith(".appx"));
  if (!file) throw new Error(`No Microsoft Store package in ${RELEASE}`);
  // The full path: the firewall refuses a rule on the short (RUNNER~1) form of the temp folder.
  const layout = realpathSync.native(mkdtempSync(join(tmpdir(), "kleaf-store-")));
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
  const exe = join(layout, "app", "kleaf.exe");
  if (!existsSync(exe)) throw new Error("The Store package holds no app\\kleaf.exe");
  const problems = await fuseProblems(exe);
  if (problems.length) throw new Error(`Store package: ${problems.join("; ")}`);

  // Developer mode lets Windows register a package from its files.
  ps(`reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AppModelUnlock" /t REG_DWORD /f /v AllowDevelopmentWithoutDevLicense /d 1 | Out-Null
    Add-AppxPackage -Register '${join(layout, "AppxManifest.xml")}'`);
  const registered = JSON.parse(ps(`Get-AppxPackage -Name '${identity.name}' | Select-Object PackageFamilyName, PackageFullName | ConvertTo-Json`)) as {
    PackageFamilyName: string;
    PackageFullName: string;
  };
  // Windows derives the family name from the identity name and the publisher: a typing mistake in either shows here.
  if (registered.PackageFamilyName !== STORE_FAMILY) {
    throw new Error(`The Store package registered as ${registered.PackageFamilyName}, and Partner Center reserved ${STORE_FAMILY}`);
  }
  // A packaged app's files under AppData are kept in the package's own folder.
  const userData = join(process.env.LOCALAPPDATA!, "Packages", registered.PackageFamilyName, "LocalCache", "Roaming", "LM Korvin");
  const launcher = join(layout, "..", `kleaf-store-${Date.now()}.cmd`);
  writeFileSync(
    launcher,
    `@echo off\r\npowershell -NoProfile -Command "Start-Process 'shell:AppsFolder\\${registered.PackageFamilyName}!kleaf'; Start-Sleep 25; if (-not (Get-Process -Name 'kleaf' -ErrorAction SilentlyContinue)) { exit 3 }; Stop-Process -Name 'kleaf' -Force"\r\nexit /b %errorlevel%\r\n`,
  );
  try {
    // The bridge by its command, as an agent's client starts it: with no app to reach it still answers.
    const bridge = join(process.env.LOCALAPPDATA!, "Microsoft", "WindowsApps", "kleaf-mcp.exe");
    const answer = execFileSync(bridge, [], { input: '{"jsonrpc":"2.0","id":7,"method":"ping"}\n', encoding: "utf8", timeout: 30_000 });
    if (answer.trim() !== '{"jsonrpc":"2.0","id":7,"result":{}}') throw new Error(`The Store package's kleaf-mcp.exe command answered: ${answer}`);
    await offlineChecked([launcher], "launch the Microsoft Store package", { app: exe });
    if (!existsSync(userData) || readdirSync(userData).length === 0) {
      throw new Error(`The Store package kept no user data in ${userData}: it did not run as a packaged app`);
    }
  } finally {
    ps(`Remove-AppxPackage -Package '${registered.PackageFullName}'`);
  }
  await record({ storePackage: { file, bytes: statSync(join(RELEASE, file)).size, ...identity, family: registered.PackageFamilyName, userData } });
  console.log(`Microsoft Store package: registered as ${registered.PackageFamilyName}, launched offline with no outbound attempt, and its kleaf-mcp.exe command answers`);
}

// ── main ────────────────────────────────────────────────────────────────────

const [command, ...rest] = process.argv.slice(2);
if (command === "install") await install();
else if (command === "install-over") await installOver();
else if (command === "test-build") await testBuild();
else if (command === "glibc") await glibc();
else if (command === "uninstall") await uninstall();
else if (command === "store") await store();
else if (command === "offline" && rest[0] === "--") {
  const exe = existsSync(KEPT) ? readFileSync(KEPT, "utf8") : undefined;
  await offlineChecked(rest.slice(1), process.env.KORVIN_EGRESS_LABEL || "packaged suite", { app: exe });
} else {
  console.error("usage: bun desktop/ci/spike.ts install | install-over | test-build | glibc | uninstall | store | offline -- <command...>");
  process.exit(2);
}
