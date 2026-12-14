/**
 * Builds the compact geo files read by geoip.mjs from DB-IP Lite CSV
 * (scripts/geoip-update.mjs downloads it; scripts/test-geoip.mjs feeds fixtures).
 *
 * File layout (little-endian header, big-endian range starts so they sort as bytes):
 *   0   "OGTGEO\0\2"
 *   8   u32 v4Count  12 u32 v6Count  16 u32 strCount
 *   20  u32 v4Offset 24 u32 v6Offset 28 u32 strIndexOffset 32 u32 strDataOffset 36 u32 strDataLength
 *   40  16 bytes source ("2026-10 city")   56 u32 built at (unix s)   60 reserved
 *   v4 records: u32 BE start, u32 LE value index                    (8 bytes)
 *   v6 records: two u64 BE words (128-bit start), u32 LE value     (20 bytes)
 *   string index: u32 LE offset per value; string data: UTF-8
 * A record covers up to the next record's start; gaps get NO_VALUE records,
 * and neighbouring ranges with the same value are merged.
 *
 * Values: city files "CC\tRegion\tCity", ASN files "AS<number>\tOrganisation".
 */
import fs from "node:fs";
import zlib from "node:zlib";
import readline from "node:readline";
import net from "node:net";
import { GEO_HEADER, GEO_MAGIC, NO_VALUE, ipv4ToInt, ipv6ToBigInt, openGeoFile, lookupValue } from "./geoip.mjs";

/** One CSV line -> fields (quotes and doubled quotes handled). */
export function parseCsvLine(line) {
  const out = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      let value = "";
      i++;
      for (;;) {
        const q = line.indexOf('"', i);
        if (q < 0) { value += line.slice(i); i = line.length; break; }
        value += line.slice(i, q);
        if (line[q + 1] === '"') { value += '"'; i = q + 2; continue; }
        i = q + 1;
        break;
      }
      out.push(value);
      i = line.indexOf(",", i) < 0 ? line.length + 1 : line.indexOf(",", i) + 1;
    } else {
      const c = line.indexOf(",", i);
      if (c < 0) { out.push(line.slice(i)); break; }
      out.push(line.slice(i, c));
      i = c + 1;
    }
  }
  return out;
}

const clean = (s) => String(s ?? "").replace(/[\t\r\n]+/g, " ").trim().slice(0, 120);

/** Buffered append-only writer for fixed-size records. */
function recordWriter(file) {
  const fd = fs.openSync(file, "w");
  let buf = Buffer.alloc(1 << 20), used = 0, count = 0;
  return {
    write(record) {
      if (used + record.length > buf.length) { fs.writeSync(fd, buf, 0, used); used = 0; }
      record.copy(buf, used); used += record.length; count++;
    },
    close() { if (used) fs.writeSync(fd, buf, 0, used); fs.closeSync(fd); return count; },
  };
}

/**
 * CSV -> .bin. `input` is a file path (.csv or .csv.gz) or an array of lines.
 * kind "city": start,end,continent,country,region,city,...   kind "asn": start,end,asn,org
 */
export async function buildGeoFile({ input, kind, out, source }) {
  const strings = new Map();
  const values = [];
  const valueOf = (text) => {
    let i = strings.get(text);
    if (i === undefined) {
      // A flat copy: the parsed text is a slice of a 64 KB chunk and would keep the whole chunk alive
      // (194k city values held 415 MB that way)
      const own = Buffer.from(text, "utf8").toString("utf8");
      i = values.length; strings.set(own, i); values.push(own);
    }
    return i;
  };
  const v4 = recordWriter(`${out}.v4.tmp`), v6 = recordWriter(`${out}.v6.tmp`);
  let rows = 0, bad = 0;
  // v4 state
  let v4Last = null; // { start, end, value }
  const v4Emit = (start, value) => { const r = Buffer.alloc(8); r.writeUInt32BE(start, 0); r.writeUInt32LE(value, 4); v4.write(r); };
  const v4Flush = (next) => {
    if (!v4Last) return;
    v4Emit(v4Last.start, v4Last.value);
    const after = v4Last.end + 1;
    if (after <= 0xffffffff && (!next || next.start > after)) v4Emit(after, NO_VALUE);
  };
  // Exact 128-bit starts: nearby hosts may have different source assignments.
  let v6Last = null;
  const v6Emit = (start, value) => { const r = Buffer.alloc(20); r.writeBigUInt64BE(start >> 64n, 0); r.writeBigUInt64BE(start & 0xffffffffffffffffn, 8); r.writeUInt32LE(value, 16); v6.write(r); };
  const v6Flush = (next) => {
    if (!v6Last) return;
    v6Emit(v6Last.start, v6Last.value);
    const after = v6Last.end + 1n;
    if (after <= (1n << 128n) - 1n && (!next || next.start > after)) v6Emit(after, NO_VALUE);
  };

  const handle = (line) => {
    if (!line) return;
    const f = parseCsvLine(line);
    if (f.length < (kind === "city" ? 6 : 4)) { bad++; return; }
    const [a, b] = f;
    if (!net.isIP(a) || net.isIP(a) !== net.isIP(b)) { bad++; return; }
    const text = kind === "city"
      ? `${clean(f[3]).toUpperCase()}\t${clean(f[4])}\t${clean(f[5])}`
      : `${/^\d+$/.test(f[2]) ? `AS${f[2]}` : ""}\t${clean(f[3])}`;
    const value = valueOf(text);
    rows++;
    if (a.includes(":")) {
      const start = ipv6ToBigInt(a), end = ipv6ToBigInt(b);
      if (start > end || (v6Last && start <= v6Last.end)) { bad++; return; }
      if (v6Last && v6Last.value === value && start === v6Last.end + 1n) { v6Last.end = end; return; }
      const next = { start, end, value };
      v6Flush(next);
      v6Last = next;
    } else {
      const start = ipv4ToInt(a), end = ipv4ToInt(b);
      if (start > end || (v4Last && start <= v4Last.end)) { bad++; return; }
      if (v4Last && v4Last.value === value && start === v4Last.end + 1) { v4Last.end = end; return; }
      const next = { start, end, value };
      v4Flush(next);
      v4Last = next;
    }
  };

  let v4Count, v6Count;
  try {
    if (Array.isArray(input)) for (const line of input) handle(line);
    else {
      const stream = fs.createReadStream(input);
      const decoded = input.endsWith(".gz") ? stream.pipe(zlib.createGunzip()) : stream;
      stream.on("error", (error) => decoded.destroy(error));
      const lines = readline.createInterface({ input: decoded, crlfDelay: Infinity });
      try { for await (const line of lines) handle(line); }
      finally { lines.close(); decoded.destroy(); stream.destroy(); }
    }
    v4Flush(null); v6Flush(null);
  } finally { v4Count = v4.close(); v6Count = v6.close(); }

  // Assemble: header, v4, v6, string index, string data
  const data = values.map((s) => Buffer.from(s, "utf8"));
  const index = Buffer.alloc(values.length * 4);
  let offset = 0;
  data.forEach((d, i) => { index.writeUInt32LE(offset, i * 4); offset += d.length; });
  const v4Offset = GEO_HEADER, v6Offset = v4Offset + v4Count * 8, strIndexOffset = v6Offset + v6Count * 20, strDataOffset = strIndexOffset + index.length;
  if (strDataOffset + offset > 0xffffffff) throw new Error("geo file too large");
  const head = Buffer.alloc(GEO_HEADER);
  head.write(GEO_MAGIC, 0, "latin1");
  [v4Count, v6Count, values.length, v4Offset, v6Offset, strIndexOffset, strDataOffset, offset].forEach((n, i) => head.writeUInt32LE(n, 8 + i * 4));
  head.write(String(source ?? "").slice(0, 16), 40, "latin1");
  head.writeUInt32LE(Math.floor(Date.now() / 1000), 56);

  const fd = fs.openSync(out, "w");
  try {
    fs.writeSync(fd, head);
    for (const part of [`${out}.v4.tmp`, `${out}.v6.tmp`]) {
      const src = fs.openSync(part, "r");
      const chunk = Buffer.alloc(1 << 20);
      try { for (let n; (n = fs.readSync(src, chunk, 0, chunk.length, null)) > 0;) fs.writeSync(fd, chunk, 0, n); } finally { fs.closeSync(src); }
      fs.rmSync(part, { force: true });
    }
    fs.writeSync(fd, index);
    for (const d of data) fs.writeSync(fd, d);
  } finally { fs.closeSync(fd); }
  return { rows, bad, v4Count, v6Count, values: values.length, bytes: fs.statSync(out).size };
}

/**
 * Checks a built file: readable header, sorted starts, and the expected answer
 * for known addresses (`expect`: [[ip, prefix or RegExp], ...]). Throws on failure.
 */
export function verifyGeoFile(file, { minRanges = 1, expect = [] } = {}) {
  const g = openGeoFile(file);
  try {
    if (g.v4Count + g.v6Count < minRanges) throw new Error(`only ${g.v4Count + g.v6Count} ranges (expected >= ${minRanges})`);
    const check = (offset, count, size, read) => {
      const buf = Buffer.alloc(Math.min(count, 65536) * size);
      let previous = -1n;
      for (let at = 0; at < count; at += 65536) {
        const n = Math.min(65536, count - at);
        fs.readSync(g.fd, buf, 0, n * size, offset + at * size);
        for (let i = 0; i < n; i++) {
          const start = read(buf, i * size);
          if (start <= previous) throw new Error(`ranges out of order at record ${at + i}`);
          previous = start;
        }
      }
    };
    check(g.v4Offset, g.v4Count, 8, (b, o) => BigInt(b.readUInt32BE(o)));
    check(g.v6Offset, g.v6Count, g.v6Size, (b, o) => g.v6Size === 12 ? b.readBigUInt64BE(o) : (b.readBigUInt64BE(o) << 64n) | b.readBigUInt64BE(o + 8));
    for (const [ip, prefix] of expect) {
      const value = lookupValue(g, ip) ?? "";
      if (prefix instanceof RegExp ? !prefix.test(value) : !value.startsWith(prefix)) throw new Error(`${ip} -> "${value.split("\t")[0]}", expected "${prefix}"`);
    }
    return { v4: g.v4Count, v6: g.v6Count, values: g.strCount };
  } finally { fs.closeSync(g.fd); }
}
