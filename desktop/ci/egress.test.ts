// The blocked-egress gate (spike.ts) lets the update check through and nothing
// else: which monitored attempts go to the update host. Each line is in the
// format its OS's monitor records.
import { describe, expect, it } from "vitest";

import { expandIpv6, toUpdateHost } from "./egress";

const GITHUB = new Set(["140.82.121.3", expandIpv6("2606:50c0:8000::153")]);

describe("an outbound attempt to the update host", () => {
  it.each([
    // Linux: tcpdump inside the blocked network namespace.
    "12:00:01.000001 lo    In  IP 127.0.0.1.41234 > 127.0.0.53.53: 52345+ [1au] A? github.com. (39)",
    "12:00:01.000002 korvin0 Out IP 10.199.0.2.41235 > 168.63.129.16.53: 2+ AAAA? release-assets.githubusercontent.com. (54)",
    "12:00:01.000003 korvin0 Out IP 10.199.0.2.41236 > 168.63.129.16.53: 3+ HTTPS? github.com.abc.internal.cloudapp.net. (60)", // a search domain
    "12:00:01.000004 lo    In  IP 127.0.0.53 > 127.0.0.1: ICMP 127.0.0.53 udp port 53 unreachable, length 75",
    // Windows: the DNS client's log, and the firewall's audit of a blocked connection.
    "DNS lookup by LM Korvin 4321 1795585914149 github.com",
    "\\device\\harddiskvolume2\\users\\runner\\appdata\\local\\programs\\lm-korvin\\lm korvin.exe -> 140.82.121.3:443",
    // macOS: DTrace's connect() records.
    "2026 Nov 25 09:00:00 LM Korvin[812] connect family=2 port=443 ip4=140.82.121.3 ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=",
    "2026 Nov 25 09:00:00 LM Korvin[812] connect family=30 port=443 ip4=0.0.0.0 ip6=2606:50c0:8000:0000:0000:0000:0000:0153 path=",
    "2026 Nov 25 09:00:00 LM Korvin[812] connect family=1 port=0 ip4=0.0.0.0 ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=/var/run/mDNSResponder",
  ])("is allowed: %s", (attempt) => {
    expect(toUpdateHost(attempt, GITHUB)).toBe(true);
  });

  it.each([
    "12:00:01.000001 lo    In  IP 127.0.0.1.41234 > 127.0.0.53.53: 52345+ [1au] A? example.com. (39)",
    "12:00:01.000001 lo    In  IP 127.0.0.1.41234 > 127.0.0.53.53: 52345+ A? api.github.com. (39)",
    "12:00:01.000001 lo    In  IP 127.0.0.1.41234 > 127.0.0.53.53: 52345+ A? notgithub.com. (39)",
    "12:00:02.000000 korvin0 Out IP 10.199.0.2.50000 > 140.82.121.3.443: Flags [S], seq 1, length 0", // Linux blocks before any connection
    "12:00:02.000000 korvin0 Out IP 10.199.0.2.5353 > 224.0.0.251.5353: 0 PTR (QM)? _googlecast._tcp.local. (40)",
    "DNS lookup by LM Korvin 4321 1795585914149 clients2.google.com",
    "\\device\\harddiskvolume2\\users\\runner\\appdata\\local\\programs\\lm-korvin\\lm korvin.exe -> 140.82.121.3:80",
    "\\device\\harddiskvolume2\\users\\runner\\appdata\\local\\programs\\lm-korvin\\lm korvin.exe -> 8.8.8.8:443",
    "2026 Nov 25 09:00:00 LM Korvin[812] connect family=2 port=443 ip4=142.250.180.14 ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=",
    "2026 Nov 25 09:00:00 LM Korvin Helper[813] sendto family=2 port=53 ip4=8.8.8.8",
    "2026 Nov 25 09:00:00 LM Korvin[812] connect family=1 port=0 ip4=0.0.0.0 ip6=0000:0000:0000:0000:0000:0000:0000:0000 path=/var/run/syslog",
  ])("fails the gate: %s", (attempt) => {
    expect(toUpdateHost(attempt, GITHUB)).toBe(false);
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
