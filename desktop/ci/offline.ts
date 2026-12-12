// Running a command with all outbound traffic blocked and monitored, one monitor per OS:
// Linux runs the command in its own network namespace whose only route leads into a dummy
// interface, captured with tcpdump; macOS traces every connect() of the app's processes with
// DTrace (monitored only, see offlineMac); Windows blocks the app's executable in the firewall
// and reads the audited blocked connections and the DNS client's queries.
//
// The update host is the one destination allowed (ADR-0004): a launch with the update check on
// may reach for it (egress.ts tells those attempts apart) and fails on any other destination;
// with the update check off, a launch must make no outbound attempt at all.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { APP_NAME } from "../layout.mjs";
import { isRouteProbe, updateHostAddresses, updateHostAttempts } from "./egress";
import { MEASUREMENTS, mergeMeasurements } from "./measurements";
import { platform, ps, sleep, target, tempDir, waitFor } from "./steps";

type Monitored = { attempts: string[]; status: number; lookups?: string[] };

function offlineLinux(command: string[], dir: string): Monitored {
  // The namespace's only routes lead into kleaf0, a dummy interface that drops what it is
  // given; tcpdump records every packet bar the test harness's own loopback TCP.
  const pcap = join(dir, "egress.pcap");
  const script = `set -eu
    ip link set lo up
    ip link add kleaf0 type dummy
    ip addr add 10.199.0.2/24 dev kleaf0
    ip -6 addr add fd00:199::2/64 dev kleaf0 nodad
    ip link set kleaf0 up
    ip route add default via 10.199.0.1 dev kleaf0
    ip -6 route add default via fd00:199::1 dev kleaf0
    tcpdump -i any -nn -U -w "$PCAP" 'not (tcp and (host 127.0.0.1 or host ::1)) and not icmp6' 2>"$PCAP.log" &
    DUMP=$!
    # tcpdump says "listening on" once it captures; the control attempt fails a monitor that never did.
    for _ in $(seq 100); do grep -q "listening on" "$PCAP.log" && break; sleep 0.1; done
    set +e
    sudo --preserve-env -u "$SUDO_USER" env "PATH=$KLEAF_PATH" "$@"
    STATUS=$?
    # A drain for packets sent as the command exits; nothing reports when the last one is captured.
    sleep 1
    kill $DUMP
    wait $DUMP
    exit $STATUS`;
  const result = spawnSync("sudo", ["--preserve-env", "unshare", "--net", "bash", "-c", script, "offline", ...command], {
    stdio: "inherit",
    env: { ...process.env, PCAP: pcap, KLEAF_PATH: process.env.PATH }, // sudo resets PATH
  });
  const packets = execFileSync("tcpdump", ["-nn", "-r", pcap], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return { attempts: packets.split("\n").filter(Boolean), status: result.status ?? 1 };
}

async function offlineMac(command: string[], dir: string, app?: string): Promise<Monitored> {
  // Monitored, not blocked: Chromium's helpers cannot start their own sandbox inside a
  // sandbox-exec profile, and pf cannot tell the app's traffic from the runner's own
  // (docs/packaging-spike.md). DTrace records each connect() and addressed sendto() of
  // the watched processes, the DNS resolver's socket included, as it is made.
  const trace = join(dir, "connects.log");
  const name = app ? basename(app) : APP_NAME;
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
  // DTrace prints "ready" once its probes are on; compiling them can take up to two minutes.
  const ready = () => existsSync(trace) && readFileSync(trace, "utf8").includes("ready");
  await waitFor(() => ready() || dtrace.exitCode !== null, { tries: 241, every: 500 });
  if (!ready()) throw new Error("DTrace did not start");
  const result = spawnSync(command[0], command.slice(1), { stdio: "inherit" });
  // A drain for connections made as the command exits; DTrace does not report when its buffer is flushed.
  await sleep(1_000);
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

async function offlineWindows(command: string[], dir: string, app?: string): Promise<Monitored> {
  // The firewall refuses every outbound connection of the blocked executable (all of the app's
  // processes run it), auditing records each refusal, and the DNS client logs every lookup.
  const program = app ?? command[0];
  const since = new Date().toISOString();
  ps(`Set-NetFirewallProfile -All -Enabled True
    auditpol /set /subcategory:"Filtering Platform Connection" /failure:enable | Out-Null
    wevtutil sl Microsoft-Windows-DNS-Client/Operational /e:true
    New-NetFirewallRule -DisplayName "kleaf-offline" -Direction Outbound -Action Block -Program '${program}' | Out-Null`);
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
  await sleep(5_000); // the event logs are written late
  ps(`Remove-NetFirewallRule -DisplayName "kleaf-offline"`);
  const seen = (existsSync(pidsFile) ? readFileSync(pidsFile, "utf8").split(/\r?\n/).filter(Boolean) : []).map((line) => {
    const [pid, at] = line.split(" ");
    return { pid, at: Number(at) };
  });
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
  const programName = basename(program).toLowerCase();
  const attempts = [
    // Loopback stays on the computer (a test's fake release feed); the other monitors skip it too.
    ...[blocked].flat().filter((line) => line.toLowerCase().includes(programName) && !/ -> (127\.[\d.]+|::1):\d+$/.test(line)),
    ...[lookups]
      .flat()
      .filter((line) => ours(line.split(" ")[0], Number(line.split(" ")[1])))
      .map((line) => `DNS lookup by ${image} ${line}`),
  ];
  // Every lookup the DNS client logged during the run (the runner's own too), for the record.
  return { attempts, status: result.status ?? 1, lookups: [lookups].flat() };
}

/**
 * Runs `command` with all outbound traffic blocked, and returns every outbound
 * attempt the monitor saw (`app` names the executable to watch or block).
 */
function offline(command: string[], { app }: { app?: string } = {}): Promise<Monitored> | Monitored {
  const dir = tempDir("egress");
  if (platform === "linux") return offlineLinux(command, dir);
  if (platform === "darwin") return offlineMac(command, dir, app);
  return offlineWindows(command, dir, app);
}

/**
 * Proves the monitor sees an outbound attempt (a host lookup and a connection), then runs
 * `command`. With `updates` (the app's update check on) attempts to the update host are allowed.
 */
export async function offlineChecked(command: string[], label: string, { app, updates = false }: { app?: string; updates?: boolean } = {}) {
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
  await mergeMeasurements(`egress-${target}.json`, {
    [label]: {
      updateCheck: updates,
      control: [...control.attempts, ...(control.lookups ?? [])],
      attempts: elsewhere,
      updateHost: toUpdate,
      lookups: result.lookups,
      status: result.status,
    },
  });
  for (const attempt of toUpdate) console.log(`update host attempt (allowed): ${attempt}`);
  for (const attempt of elsewhere) console.error(`outbound attempt: ${attempt}`);
  if (elsewhere.length) throw new Error(`${label}: ${elsewhere.length} outbound attempts with the network blocked`);
  if (result.status !== 0) throw new Error(`${label} exited with ${result.status}`);
}
