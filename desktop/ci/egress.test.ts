// The blocked-egress gate (spike.ts) lets the update check through and nothing
// else: which monitored attempts go to the update host. Each line is in the
// format its OS's monitor records.
import { describe, expect, it } from "vitest";

import { expandIpv6, isRouteProbe, toUpdateHost, updateHostAttempts } from "./egress";

const GITHUB = new Set(["140.82.121.3", expandIpv6("2606:50c0:8000::153")]);

describe("an outbound attempt to the update host", () => {
  it.each([
    // Linux: tcpdump inside the blocked network namespace.
    "12:00:01.000001 lo    In  IP 127.0.0.1.41234 > 127.0.0.53.53: 52345+ [1au] A? github.com. (39)",
    "12:00:01.000002 korvin0 Out IP 10.199.0.2.41235 > 168.63.129.16.53: 2+ AAAA? release-assets.githubusercontent.com. (54)",
    "12:00:01.000003 korvin0 Out IP 10.199.0.2.41236 > 168.63.129.16.53: 3+ HTTPS? github.com.abc.internal.cloudapp.net. (60)", // a search domain
    "01:41:30.032632 lo    In  IP 127.0.0.1.52137 > 127.0.0.53.53: 44304+ Type65? github.com. (28)", // an older tcpdump's name for HTTPS
    "12:00:01.000004 lo    In  IP 127.0.0.53 > 127.0.0.1: ICMP 127.0.0.53 udp port 53 unreachable, length 75",
    // Windows: the DNS client's log, and the firewall's audit of a blocked connection.
    "DNS lookup by kleaf 4321 1795585914149 github.com",
    "\\device\\harddiskvolume2\\users\\runner\\appdata\\local\\programs\\lm-korvin\\kleaf.exe -> 140.82.121.3:443",
    // macOS: DTrace's connect() records.
    "2026 Nov 25 09:00:00 kleaf[812] connect family=2 port=443 ip4=140.82.121.3 ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=",
    "2026 Nov 25 09:00:00 kleaf[812] connect family=30 port=443 ip4=0.0.0.0 ip6=2606:50c0:8000:0000:0000:0000:0000:0153 path=",
    "2026 Dec  5 01:58:06 kleaf Helper[5346] connect family=30 port=443 ip4=0.0.0.0 ip6=2001:4860:4860:0000:0000:0000:0000:8888 path=", // Chromium's IPv6 route probe
  ])("is allowed: %s", (attempt) => {
    expect(toUpdateHost(attempt, GITHUB)).toBe(true);
  });

  it.each([
    "12:00:01.000001 lo    In  IP 127.0.0.1.41234 > 127.0.0.53.53: 52345+ [1au] A? example.com. (39)",
    "12:00:01.000001 lo    In  IP 127.0.0.1.41234 > 127.0.0.53.53: 52345+ A? api.github.com. (39)",
    "12:00:01.000001 lo    In  IP 127.0.0.1.41234 > 127.0.0.53.53: 52345+ A? notgithub.com. (39)",
    "12:00:02.000000 korvin0 Out IP 10.199.0.2.50000 > 140.82.121.3.443: Flags [S], seq 1, length 0", // Linux blocks before any connection
    "12:00:02.000000 korvin0 Out IP 10.199.0.2.5353 > 224.0.0.251.5353: 0 PTR (QM)? _googlecast._tcp.local. (40)",
    "DNS lookup by kleaf 4321 1795585914149 clients2.google.com",
    "\\device\\harddiskvolume2\\users\\runner\\appdata\\local\\programs\\lm-korvin\\kleaf.exe -> 140.82.121.3:80",
    "\\device\\harddiskvolume2\\users\\runner\\appdata\\local\\programs\\lm-korvin\\kleaf.exe -> 8.8.8.8:443",
    "2026 Nov 25 09:00:00 kleaf[812] connect family=2 port=443 ip4=142.250.180.14 ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=",
    "2026 Nov 25 09:00:00 kleaf Helper[813] sendto family=2 port=53 ip4=8.8.8.8",
    "2026 Nov 25 09:00:00 kleaf[812] connect family=1 port=0 ip4=0.0.0.0 ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=/var/run/syslog",
    // A macOS lookup shows no name: only the run decides (updateHostAttempts).
    "2026 Nov 25 09:00:00 kleaf[812] connect family=1 port=0 ip4=0.0.0.0 ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=/var/run/mDNSResponder",
  ])("fails the gate: %s", (attempt) => {
    expect(toUpdateHost(attempt, GITHUB)).toBe(false);
  });
});

describe("Chromium's IPv6 route probe", () => {
  it("is told apart from a connection, whatever the update check is set to", () => {
    const probe = "2026 Dec  5 11:35:13 kleaf Helper[71150] connect family=30 port=443 ip4=0.0.0.0 ip6=2001:4860:4860:0000:0000:0000:0000:8888 path=";
    expect(isRouteProbe(probe)).toBe(true);
    expect(isRouteProbe(probe.replace("8888", "8844"))).toBe(false);
    expect(isRouteProbe("2026 Dec  5 11:35:13 kleaf[812] connect family=2 port=443 ip4=140.82.121.3 ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=")).toBe(false);
  });
});

describe("expandIpv6", () => {
  it.each([
    ["2606:50c0:8000::153", "2606:50c0:8000:0000:0000:0000:0000:0153"],
    ["::1", "0000:0000:0000:0000:0000:0000:0000:0001"],
    ["2001:db8:1:2:3:4:5:6", "2001:0db8:0001:0002:0003:0004:0005:0006"],
  ])("writes %s as DTrace prints it", (address, expanded) => {
    expect(expandIpv6(address)).toBe(expanded);
  });
});

describe("a run's attempts to the update host", () => {
  const mac = (pid: number, what: string) => `2026 Nov 25 09:00:00 kleaf Helper[${pid}] connect ${what}`;
  const lookup = (pid: number) =>
    mac(pid, "family=1 port=0 ip4=0.0.0.0 ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=/var/run/mDNSResponder");
  const connect = (pid: number, ip4: string) =>
    mac(pid, `family=2 port=443 ip4=${ip4} ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=`);

  it("allows a process's macOS lookups up to the number of its connections to the update host, in any order", () => {
    const run = [connect(813, "140.82.121.3"), lookup(813), lookup(813), connect(813, "140.82.121.3")];
    expect(updateHostAttempts(run, GITHUB)).toEqual(run);
  });

  it("refuses macOS lookups beyond them, or of a process with none", () => {
    const extra = [lookup(813), lookup(813), connect(813, "140.82.121.3")];
    expect(updateHostAttempts(extra, GITHUB)).toEqual([extra[0], extra[2]]); // the second lookup fails the gate
    const elsewhere = [lookup(813), connect(813, "142.250.180.14")];
    expect(updateHostAttempts(elsewhere, GITHUB)).toEqual([]);
    const otherProcess = [lookup(900), connect(813, "140.82.121.3")];
    expect(updateHostAttempts(otherProcess, GITHUB)).toEqual([connect(813, "140.82.121.3")]);
  });

  it("judges every other line on its own", () => {
    const linux = [
      "12:00:01.000001 lo    In  IP 127.0.0.1.41234 > 127.0.0.53.53: 52345+ [1au] A? github.com. (39)",
      "12:00:01.000001 lo    In  IP 127.0.0.1.41234 > 127.0.0.53.53: 52345+ [1au] A? example.com. (39)",
    ];
    expect(updateHostAttempts(linux, GITHUB)).toEqual([linux[0]]);
  });
});
