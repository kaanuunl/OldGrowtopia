/**
 * Downloads this month's DB-IP Lite databases (IP to City + IP to ASN, CC BY 4.0,
 * free without an account) and turns them into data/geo/*.bin for
 * src/lib/geo/geoip.mjs. Player IPs never leave the server: lookups are local.
 *
 *   node scripts/geoip-update.mjs            # this month (falls back to last month early on the 1st)
 *   node scripts/geoip-update.mjs --force    # rebuild even if this month is installed
 *   node scripts/geoip-update.mjs --month 2026-10
 *
 * The ops monitor runs it once a month by itself. A failed download, a damaged
 * file or a failed check keeps the files in use; only a verified build replaces
 * them (new files under new names, then data/geo/current.json is swapped).
 * Exit code 0 = installed or already current, 1 = failed (old data kept).
 */
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { verifyGeoFile } from "../src/lib/geo/geoip-build.mjs";
import { installGeoGeneration, withGeoUpdateLock } from "../src/lib/geo/geoip-install.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.env.GEO_DIR || path.join(root, "data", "geo");
const args = process.argv.slice(2);
const force = args.includes("--force");
const wanted = args.includes("--month") ? args[args.indexOf("--month") + 1] : null;

const DBS = {
  // Countries move between releases (DB-IP puts parts of Google's IPv6 in Montreal), so IPv6 only has to
  // resolve to some country; the network owner is stable and is checked exactly
  city: { min: 20 * 1024 * 1024, minRanges: 1_000_000, expect: [["8.8.8.8", "US"], ["2001:4860:4860::8888", /^[A-Z]{2}	/]] },
  asn: { min: 2 * 1024 * 1024, minRanges: 200_000, expect: [["8.8.8.8", "AS15169"], ["1.1.1.1", "AS13335"], ["2001:4860:4860::8888", "AS15169"]] },
};

const log = (msg) => console.log(`[geoip] ${msg}`);
const monthOf = (d) => d.toISOString().slice(0, 7);
function months() {
  if (wanted) { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(wanted)) throw new Error("--month must look like 2026-10"); return [wanted]; }
  const now = new Date();
  const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));
  return [monthOf(now), monthOf(previous)];
}
function readPointer() {
  try { return JSON.parse(fs.readFileSync(path.join(DIR, "current.json"), "utf8")); } catch { return null; }
}

async function download(kind, month, to) {
  const url = `https://download.db-ip.com/free/dbip-${kind}-lite-${month}.csv.gz`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15 * 60_000) });
  if (res.status === 404) return false;
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  const part = `${to}.part`;
  try {
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part));
    const size = fs.statSync(part).size;
    const expected = Number(res.headers.get("content-length"));
    if (expected && size !== expected) throw new Error(`${kind} download incomplete (${size} of ${expected} bytes)`);
    if (size < DBS[kind].min) throw new Error(`${kind} download too small (${size} bytes)`);
    fs.renameSync(part, to);
  } finally { fs.rmSync(part, { force: true }); }
  return true;
}

async function main() {
  fs.mkdirSync(path.join(DIR, "download"), { recursive: true });
  const current = readPointer();
  const candidates = months();
  const currentValid = current?.format === 2 && ["city", "asn"].every((k) => {
    if (typeof current[k] !== "string" || !/^dbip-[a-z0-9-]+\.bin$/.test(current[k])) return false;
    try { verifyGeoFile(path.join(DIR, current[k]), { minRanges: DBS[k].minRanges }); return true; } catch { return false; }
  });
  if (!force && currentValid && current?.month === candidates[0]) {
    log(`already current (${current.month})`);
    return;
  }
  for (const month of candidates) {
    if (!force && currentValid && current?.month === month) {
      log(`${month} already installed`);
      return;
    }
    const inputs = {};
    let missing = false;
    for (const kind of Object.keys(DBS)) {
      const gz = path.join(DIR, "download", `dbip-${kind}-lite-${month}.csv.gz`);
      if (!fs.existsSync(gz) && !(await download(kind, month, gz))) { missing = true; break; }
      inputs[kind] = gz;
    }
    if (missing) { log(`${month} is not published yet`); continue; }
    await installGeoGeneration({ dir: DIR, month, inputs, checks: DBS, log });
    log(`installed ${month}`);
    // Keep the previous generation for rollback and readers still using it.
    // Only recognized older downloads are removed; never arbitrary directory contents.
    for (const name of fs.readdirSync(path.join(DIR, "download"))) if (/^dbip-(city|asn)-lite-\d{4}-\d{2}\.csv\.gz$/.test(name) && !name.includes(month)) {
      try { fs.rmSync(path.join(DIR, "download", name), { force: true }); } catch { /* retry next update */ }
    }
    return;
  }
  throw new Error(`no DB-IP Lite release found for ${candidates.join(" or ")}`);
}

withGeoUpdateLock(DIR, main).catch((error) => {
  console.error(`[geoip] update failed, keeping the current data: ${error.message}`);
  process.exitCode = 1;
});
