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

/** The addresses the update host's names resolve to here and now (the app looked them up moments ago). */
export async function updateHostAddresses() {
  const found = await Promise.all(UPDATE_HOSTS.map((host) => lookup(host, { all: true }).catch(() => [])));
  return new Set(found.flat().map(({ address, family }) => (family === 6 ? expandIpv6(address) : address)));
}

const isUpdateName = (name: string) => UPDATE_HOSTS.some((host) => name === host || name.startsWith(`${host}.`));

/**
 * Whether `attempt` goes to the update host: a lookup of one of its names (a
 * search domain may follow), the blocked resolver's refusal of a lookup, or a
 * connection to port 443 of one of `addresses`. On macOS a lookup is a
 * connection to mDNSResponder, which does not show the name; the connection
 * that follows it does show the address.
 */
export function toUpdateHost(attempt: string, addresses: Set<string>) {
  const query = attempt.match(/ (?:A|AAAA|HTTPS)\? (\S+?)\.? \(\d+\)$/);
  if (query) return isUpdateName(query[1]);
  if (/ ICMP \S+ udp port 53 unreachable/.test(attempt)) return true;

  const windowsLookup = attempt.match(/^DNS lookup by .+ \d+ \d+ (\S+)$/);
  if (windowsLookup) return isUpdateName(windowsLookup[1]);
  const windowsBlocked = attempt.match(/ -> (.+):(\d+)$/);
  if (windowsBlocked) return windowsBlocked[2] === "443" && addresses.has(windowsBlocked[1]);

  const macConnect = attempt.match(/ connect family=(\d+) port=(\d+) ip4=(\S+) ip6=(\S+) path=(.*)$/);
  if (macConnect) {
    const [, family, port, ip4, ip6, path] = macConnect;
    if (family === "1") return path === "/var/run/mDNSResponder";
    return port === "443" && addresses.has(family === "2" ? ip4 : ip6);
  }
  return false;
}
