// What the blocked-egress gate (spike.ts) lets through while the update check
// is on: attempts to reach the update host (ADR-0004), and nothing else. The
// monitors record lines in their own formats: tcpdump on Linux, the DNS client's
// log and the firewall's audit on Windows, DTrace's connect() records on macOS.
import { lookup } from "node:dns/promises";

import { UPDATE_HOSTS } from "../network-policy";

/** An IPv6 address in full, as DTrace prints one: eight groups of four hex digits. */
export function expandIpv6(address: string) {
  const [head, tail = ""] = address.toLowerCase().split("::");
  const groups = (part: string) => (part ? part.split(":") : []);
  const missing = 8 - groups(head).length - groups(tail).length;
  return [...groups(head), ...Array(address.includes("::") ? missing : 0).fill("0"), ...groups(tail)]
    .map((group) => group.padStart(4, "0"))
    .join(":");
}

/** Whether the IPv4 `address` is inside `cidr`. */
function inCidr(address: string, cidr: string) {
  const [base, bits] = cidr.split("/");
  if (address.includes(":") || base.includes(":")) return false;
  const number = (ip: string) => ip.split(".").reduce((sum, part) => sum * 256 + Number(part), 0);
  const size = 2 ** (32 - Number(bits));
  return Math.floor(number(address) / size) === Math.floor(number(base) / size);
}

/**
 * The update host's addresses: what its names resolve to here and now, and GitHub's own list of
 * its web addresses, because github.com answers each lookup with one of many and the app's answer
 * a moment ago need not be this one.
 * The list is asked for with the workflow's token when the step has one: without it GitHub allows
 * 60 requests an hour from an address, which shared runners use up, and a refusal falls back to the
 * lookups alone.
 */
export async function updateHostAddresses(): Promise<Pick<Set<string>, "has">> {
  const found = await Promise.all(UPDATE_HOSTS.map((host) => lookup(host, { all: true }).catch(() => [])));
  const exact = new Set(found.flat().map(({ address, family }) => (family === 6 ? expandIpv6(address) : address)));
  const token = process.env.GITHUB_TOKEN;
  const meta: { web?: string[] } = await fetch("https://api.github.com/meta", token ? { headers: { authorization: `Bearer ${token}` } } : {})
    .then((response) => (response.ok ? response.json() : {}))
    .catch(() => ({}));
  const ranges = meta.web ?? [];
  return { has: (address) => exact.has(address) || ranges.some((cidr) => inCidr(address, cidr)) };
}

/**
 * Before a lookup, Chromium asks the system whether IPv6 has a route by connecting a UDP socket to
 * this fixed address. Nothing is sent (the Linux gate's packet capture shows none), but DTrace
 * records the connect() call.
 */
const IPV6_PROBE = "2001:4860:4860:0000:0000:0000:0000:8888";

/** A route probe: a connect() that sends nothing, so not an outbound attempt whether or not updates are on. */
export const isRouteProbe = (attempt: string) => attempt.includes(` connect family=30 `) && attempt.includes(` ip6=${IPV6_PROBE} `);

const isUpdateName = (name: string) => UPDATE_HOSTS.some((host) => name === host || name.startsWith(`${host}.`));

/**
 * Whether `attempt` goes to the update host: a lookup of one of its names (a
 * search domain may follow), the blocked resolver's refusal of a lookup, or a
 * connection to port 443 of one of `addresses`. A macOS lookup (a connection
 * to mDNSResponder) shows no name: updateHostAttempts judges those over the run.
 */
export function toUpdateHost(attempt: string, addresses: Pick<Set<string>, "has">) {
  const query = attempt.match(/ (?:A|AAAA|HTTPS|Type65)\? (\S+?)\.? \(\d+\)$/);
  if (query) return isUpdateName(query[1]);
  if (/ ICMP \S+ udp port 53 unreachable/.test(attempt)) return true;

  const windowsLookup = attempt.match(/^DNS lookup by .+ \d+ \d+ (\S+)$/);
  if (windowsLookup) return isUpdateName(windowsLookup[1]);
  const windowsBlocked = attempt.match(/ -> (.+):(\d+)$/);
  if (windowsBlocked) return windowsBlocked[2] === "443" && addresses.has(windowsBlocked[1]);

  const macConnect = attempt.match(/ connect family=(\d+) port=(\d+) ip4=(\S+) ip6=(\S+) path=(.*)$/);
  if (macConnect) {
    const [, family, port, ip4, ip6] = macConnect;
    if (family === "30" && ip6 === IPV6_PROBE) return true;
    return family !== "1" && port === "443" && addresses.has(family === "2" ? ip4 : ip6);
  }
  return false;
}

const isMacLookup = (attempt: string) => / connect family=1 .* path=\/var\/run\/mDNSResponder$/.test(attempt);
const macProcess = (attempt: string) => attempt.match(/\[(\d+)\] connect /)?.[1];

/**
 * The attempts of a run that go to the update host. A macOS lookup (a
 * connection to mDNSResponder) shows no name, so a process's lookups pass only
 * up to the number of its connections to the update host; DTrace's per-CPU
 * buffers may print them out of order, so order is not used. Every other line
 * is judged on its own; Linux's ICMP refusal of a lookup passes because the
 * refused query is its own line, judged by name.
 */
export function updateHostAttempts(attempts: string[], addresses: Pick<Set<string>, "has">) {
  const allowed = attempts.filter((attempt) => toUpdateHost(attempt, addresses));
  const budget = new Map<string | undefined, number>();
  for (const attempt of allowed) budget.set(macProcess(attempt), (budget.get(macProcess(attempt)) ?? 0) + 1);
  return attempts.filter((attempt) => {
    if (!isMacLookup(attempt)) return allowed.includes(attempt);
    const left = budget.get(macProcess(attempt)) ?? 0;
    budget.set(macProcess(attempt), left - 1);
    return left > 0;
  });
}
