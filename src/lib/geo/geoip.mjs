/**
 * OFFLINE IP GEOLOCATION - shared by the ops monitor (scripts/ops-monitor.mjs,
 * enriches events when it writes them) and the website (Security Center).
 *
 * No IP ever leaves the server: lookups read DB-IP Lite data (CC BY 4.0,
 * "IP geolocation by DB-IP", https://db-ip.com) converted by
 * scripts/geoip-update.mjs into data/geo/*.bin (format: geoip-build.mjs).
 *
 * Memory stays small: nothing is loaded. A lookup binary-searches the file
 * with positional reads (about 22 reads of 8-12 bytes, served from the OS
 * file cache); the last 2,000 answers are kept.
 *
 * data/geo/current.json names the active files. The updater writes new files
 * under new names and then swaps that pointer, so a reader never sees a file
 * being replaced (Windows cannot replace a file another process has open).
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export const GEO_MAGIC = "OGTGEO\u0000\u0002";
export const GEO_HEADER = 64;
export const NO_VALUE = 0xffffffff;
export const GEO_ATTRIBUTION = "IP geolocation by DB-IP";
export const GEO_ATTRIBUTION_URL = "https://db-ip.com";

/* ------------------------------------------------------------------ */
/* Addresses                                                           */
/* ------------------------------------------------------------------ */

/** Canonical address or null: trims brackets/zone, unwraps ::ffff:1.2.3.4. */
export function normalizeIp(value) {
  let ip = String(value ?? "").trim();
  if (!ip || ip.length > 64) return null;
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  ip = ip.replace(/%.*$/, "");
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) ip = mapped[1];
  const version = net.isIP(ip);
  if (version === 4) return ip;
  if (version === 6) {
    const n = ipv6ToBigInt(ip);
    if (n >> 32n === 0xffffn) {
      const v4 = Number(n & 0xffffffffn);
      return [v4 >>> 24, (v4 >>> 16) & 255, (v4 >>> 8) & 255, v4 & 255].join(".");
    }
    return ip.toLowerCase();
  }
  return null;
}

/** The first IPv4/IPv6 address in a text ("... from 1.2.3.4" in event details), or null. */
export function extractIp(text) {
  for (const m of String(text ?? "").matchAll(/[0-9A-Fa-f:.]{7,45}/g)) {
    const candidate = m[0].replace(/^[:.]+|[:.]+$/g, "");
    const ip = normalizeIp(candidate);
    if (ip && (ip.includes(".") || (ip.match(/:/g) ?? []).length >= 2)) return ip;
  }
  return null;
}

/** IPv4 as an unsigned 32-bit number. */
export function ipv4ToInt(ip) {
  const p = ip.split(".").map(Number);
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

/** IPv6 as a BigInt. */
export function ipv6ToBigInt(ip) {
  let text = ip;
  const v4 = text.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) {
    const n = ipv4ToInt(v4[1]);
    text = text.slice(0, -v4[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = text.includes("::") ? text.split("::") : [text, null];
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === null ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  let n = 0n;
  for (const g of groups) n = (n << 16n) + BigInt(parseInt(g || "0", 16));
  return n;
}

/** Private, loopback, link-local and other non-internet addresses (no country). */
export function isPrivateIp(ip) {
  if (net.isIP(ip) === 4) {
    const n = ipv4ToInt(ip);
    const inRange = (base, bits) => (n >>> (32 - bits)) === (ipv4ToInt(base) >>> (32 - bits));
    return inRange("10.0.0.0", 8) || inRange("127.0.0.0", 8) || inRange("172.16.0.0", 12) || inRange("192.168.0.0", 16) ||
      inRange("169.254.0.0", 16) || inRange("100.64.0.0", 10) || inRange("0.0.0.0", 8) || n >= ipv4ToInt("224.0.0.0");
  }
  const n = ipv6ToBigInt(ip);
  return n <= 1n || (n >> 121n) === 0x7en /* fc00::/7 */ || (n >> 118n) === 0x3fan /* fe80::/10 */ || (n >> 120n) === 0xffn /* ff00::/8 */;
}

/** 🇹🇷 for "TR". Windows browsers show the two letters instead, so the code is always printed too. */
export function flagEmoji(code) {
  const cc = String(code ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return "";
  return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/* ------------------------------------------------------------------ */
/* Reading a .bin file                                                 */
/* ------------------------------------------------------------------ */

/** Opens one geo file; throws on a damaged one. */
export function openGeoFile(file) {
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(GEO_HEADER);
    if (fs.readSync(fd, head, 0, GEO_HEADER, 0) !== GEO_HEADER) throw new Error("geo header truncated");
    const magic = head.toString("latin1", 0, 8);
    if (![GEO_MAGIC, "OGTGEO\u0000\u0001"].includes(magic)) throw new Error(`${path.basename(file)} is not a geo file`);
    const h = {
      v4Count: head.readUInt32LE(8), v6Count: head.readUInt32LE(12), strCount: head.readUInt32LE(16),
      v4Offset: head.readUInt32LE(20), v6Offset: head.readUInt32LE(24), strIndexOffset: head.readUInt32LE(28),
      strDataOffset: head.readUInt32LE(32), strDataLength: head.readUInt32LE(36),
      source: head.toString("latin1", 40, 56).replace(/\0+$/, ""), builtAt: head.readUInt32LE(56),
    };
    const v6Size = magic === GEO_MAGIC ? 20 : 12;
    if (h.v4Offset !== GEO_HEADER || h.v6Offset !== h.v4Offset + h.v4Count * 8 ||
      h.strIndexOffset !== h.v6Offset + h.v6Count * v6Size || h.strDataOffset !== h.strIndexOffset + h.strCount * 4 ||
      h.strDataOffset + h.strDataLength !== fs.fstatSync(fd).size) throw new Error(`${path.basename(file)} has an invalid layout or is truncated`);
    return { fd, file, v6Size, ...h };
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
}

const scratch = Buffer.alloc(20);
function readAt(fd, length, position) {
  if (fs.readSync(fd, scratch, 0, length, position) !== length) throw new Error("geo record truncated");
  return scratch;
}

/** Index of the last record whose start <= key (or -1). `compare(i)` < 0 means record i starts after the key. */
function lastAtOrBelow(count, startsAfter) {
  let lo = 0, hi = count - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (startsAfter(mid)) hi = mid - 1;
    else { found = mid; lo = mid + 1; }
  }
  return found;
}

function valueAt(g, index) {
  if (index === NO_VALUE || index >= g.strCount) return null;
  const at = readAt(g.fd, index + 1 < g.strCount ? 8 : 4, g.strIndexOffset + index * 4);
  const start = at.readUInt32LE(0);
  const end = index + 1 < g.strCount ? at.readUInt32LE(4) : g.strDataLength;
  if (start > end || end > g.strDataLength || end - start > 1024) throw new Error("geo string offset invalid");
  const buf = Buffer.alloc(end - start);
  if (fs.readSync(g.fd, buf, 0, buf.length, g.strDataOffset + start) !== buf.length) throw new Error("geo string truncated");
  return buf.toString("utf8");
}

/** The stored text for an address ("TR\tIstanbul\tIstanbul" / "AS9121\tTurk Telekom"), or null. */
export function lookupValue(g, ip) {
  if (net.isIP(ip) === 4) {
    const key = ipv4ToInt(ip);
    const i = lastAtOrBelow(g.v4Count, (k) => readAt(g.fd, 4, g.v4Offset + k * 8).readUInt32BE(0) > key);
    return i < 0 ? null : valueAt(g, readAt(g.fd, 8, g.v4Offset + i * 8).readUInt32LE(4));
  }
  if (net.isIP(ip) !== 6) return null;
  const key = ipv6ToBigInt(ip), size = g.v6Size;
  const i = lastAtOrBelow(g.v6Count, (k) => {
    const b = readAt(g.fd, size - 4, g.v6Offset + k * size);
    const start = b.readBigUInt64BE(0);
    return size === 12 ? start > key >> 64n : ((start << 64n) | b.readBigUInt64BE(8)) > key;
  });
  return i < 0 ? null : valueAt(g, readAt(g.fd, size, g.v6Offset + i * size).readUInt32LE(size - 4));
}

/* ------------------------------------------------------------------ */
/* The reader                                                          */
/* ------------------------------------------------------------------ */

/**
 * A reader over a geo directory (data/geo by default). Answers
 *   { ip, private, country, region, city, asn, org }  - fields null when unknown
 * or null for something that is not an IP address.
 */
export function createGeoReader(dir = process.env.GEO_DIR || path.join(process.cwd(), "data", "geo")) {
  let files = { city: null, asn: null, pointerMtime: -1, checkedAt: 0, month: "" };
  const cache = new Map();

  function refresh() {
    const now = Date.now();
    if (now - files.checkedAt < 10 * 60_000 && files.pointerMtime >= 0) return;
    files.checkedAt = now;
    let stat;
    try { stat = fs.statSync(path.join(dir, "current.json")); } catch { return; }
    if (stat.mtimeMs === files.pointerMtime) return;
    let pointer;
    try { pointer = JSON.parse(fs.readFileSync(path.join(dir, "current.json"), "utf8")); } catch { return; }
    const open = (name) => {
      if (typeof name !== "string" || !/^[A-Za-z0-9._-]+\.bin$/.test(name)) return null;
      try { return openGeoFile(path.join(dir, name)); } catch { return null; }
    };
    const city = open(pointer.city), asn = open(pointer.asn);
    // Never replace a working generation with damaged or partially published files.
    if ((pointer.city && !city) || (pointer.asn && !asn)) {
      for (const g of [city, asn]) if (g) fs.closeSync(g.fd);
      return;
    }
    for (const old of [files.city, files.asn]) if (old) try { fs.closeSync(old.fd); } catch { /* already closed */ }
    files = { city, asn, pointerMtime: stat.mtimeMs, checkedAt: now, month: String(pointer.month ?? "") };
    cache.clear();
  }

  function lookup(value) {
    const ip = normalizeIp(value);
    if (!ip) return null;
    refresh();
    const hit = cache.get(ip);
    if (hit) return hit;
    const out = { ip, private: isPrivateIp(ip), country: null, region: null, city: null, asn: null, org: null };
    if (!out.private) {
      try {
        const loc = files.city ? lookupValue(files.city, ip) : null;
        if (loc) {
          const [cc, region, city] = loc.split("\t");
          out.country = /^[A-Z]{2}$/.test(cc) && cc !== "ZZ" ? cc : null;
          out.region = region || null;
          out.city = city || null;
        }
        const as = files.asn ? lookupValue(files.asn, ip) : null;
        if (as) { const [asn, org] = as.split("\t"); out.asn = asn || null; out.org = org || null; }
      } catch { /* a damaged file answers "unknown"; the next pointer change reopens */ }
    }
    if (cache.size >= 2000) cache.delete(cache.keys().next().value);
    cache.set(ip, out);
    return out;
  }

  function info() {
    refresh();
    const describe = (g) => g ? { source: g.source, builtAt: g.builtAt, ranges: g.v4Count + g.v6Count } : null;
    return { dir, month: files.month, city: describe(files.city), asn: describe(files.asn) };
  }

  function close() {
    for (const g of [files.city, files.asn]) if (g) try { fs.closeSync(g.fd); } catch { /* ignore */ }
    files = { city: null, asn: null, pointerMtime: -1, checkedAt: 0, month: "" };
    cache.clear();
  }

  return { lookup, info, close };
}

let shared = null;
/** Lookup with the default reader (data/geo or GEO_DIR). */
export function geoLookup(ip) {
  shared ??= createGeoReader();
  return shared.lookup(ip);
}
export function geoInfo() {
  shared ??= createGeoReader();
  return shared.info();
}
export function closeGeoReader() { shared?.close(); shared = null; }
