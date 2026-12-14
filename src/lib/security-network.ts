import { normalizeIp } from "./geo/geoip.mjs";

export type SecurityNetwork = { addresses: string[]; clientMac: string | null; provenance: "recorded" | "legacy-detail" };
const SUFFIX = / \[network ip=([^\s\]]+)(?: client_mac=([0-9a-f:]+))?\]$/i;
const MAC = /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi;

/** Candidates are validated by node:net; no geolocation request leaves the server. */
export function addressesInText(value: string): string[] {
  const found = new Set<string>();
  for (const match of value.matchAll(/[0-9a-f:.%]+/gi)) {
    let candidate = match[0].replace(/^\.+|\.+$/g, "");
    if (!candidate.includes(":") && !candidate.includes(".")) continue;
    let ip = normalizeIp(candidate);
    // Text such as the rate-limit key `login:ip:8.8.8.8` leaves one delimiter colon.
    if (!ip && candidate.startsWith(":") && !candidate.startsWith("::")) ip = normalizeIp(candidate.slice(1));
    if (!ip && candidate.endsWith(":") && !candidate.endsWith("::")) ip = normalizeIp(candidate.slice(0, -1));
    if (!ip && /^\d+\.\d+\.\d+\.\d+:\d+$/.test(candidate)) ip = normalizeIp(candidate.split(":")[0]);
    if (ip) found.add(ip);
  }
  return [...found].slice(0, 20);
}

export function eventNetwork(event: { source?: string; detail?: string | null }): SecurityNetwork {
  const detail = event.detail ?? "", suffix = detail.match(SUFFIX);
  const ip = normalizeIp(suffix?.[1]);
  const mac = event.source === "game" && /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(suffix?.[2] ?? "") ? suffix![2].toLowerCase() : null;
  return ip ? { addresses: [ip], clientMac: mac, provenance: "recorded" }
    : { addresses: addressesInText(detail.replace(MAC, "[device]")), clientMac: null, provenance: "legacy-detail" };
}

export function withoutNetworkSuffix(detail: string): string { return detail.replace(SUFFIX, ""); }

/** Store request-time address, preserving the metadata even when the original detail is long. */
export function withNetworkAddress(detail: string, value: unknown): string {
  const ip = normalizeIp(value);
  if (!ip) return detail.slice(0, 768);
  const suffix = ` [network ip=${ip}]`;
  return withoutNetworkSuffix(detail).slice(0, 768 - suffix.length) + suffix;
}

export function redactNetworkText(value: string): string {
  return value.replace(/ \[network [^\]]*\]/gi, "")
    .replace(MAC, "[device hidden]")
    .replace(/[0-9a-f:.%]+/gi, (token) => addressesInText(token).length ? "[address hidden]" : token);
}

/** Raw-detail searching would let another staff member infer a hidden IP from matching rows. */
export function securitySearchColumns(role: string): readonly string[] {
  return role === "DEVELOPER" || role === "FOUNDER" ? ["growid", "actor", "kind", "detail"] : ["growid", "kind"];
}

/** Data-layer projection: no IP/MAC or infrastructure record is sent to other staff. */
export function securityEventForRole<T extends { source: string; detail: string }>(event: T, role: string): (T & { network: SecurityNetwork | null }) | null {
  if (role !== "DEVELOPER" && role !== "FOUNDER" && role !== "ADMIN") return null;
  if (role === "DEVELOPER" || role === "FOUNDER") return { ...event, network: eventNetwork(event) };
  if (event.source !== "site" && event.source !== "game") return null;
  const safe = Object.fromEntries(Object.entries(event).map(([key, value]) => [key, typeof value === "string" ? redactNetworkText(value) : value])) as T;
  return { ...safe, network: null };
}
