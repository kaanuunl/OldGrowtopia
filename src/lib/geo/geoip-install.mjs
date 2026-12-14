import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { buildGeoFile, verifyGeoFile } from "./geoip-build.mjs";
import { GEO_ATTRIBUTION, GEO_ATTRIBUTION_URL } from "./geoip.mjs";

/** Publish only after every database passes. Existing open files are never overwritten. */
export async function installGeoGeneration({ dir, month, inputs, checks, log = () => {} }) {
  const generation = randomUUID();
  const created = [], built = {};
  const temporaryPointer = path.join(dir, `current-${generation}.tmp`);
  let installed = false;
  try {
    for (const kind of ["city", "asn"]) {
      const name = `dbip-${kind}-${month}-${generation}.bin`, out = path.join(dir, name);
      created.push(out, `${out}.v4.tmp`, `${out}.v6.tmp`);
      const stats = await buildGeoFile({ input: inputs[kind], kind, out, source: `${month} ${kind}` });
      if (stats.bad) throw new Error(`${kind}: ${stats.bad} invalid or overlapping rows`);
      const verified = verifyGeoFile(out, checks?.[kind]);
      built[kind] = name;
      log(`${kind}: ${verified.v4} IPv4 + ${verified.v6} IPv6 ranges; ${(stats.bytes / 1048576).toFixed(1)} MB`);
    }
    const pointer = { format: 2, month, ...built, updatedAt: new Date().toISOString(), attribution: GEO_ATTRIBUTION, url: GEO_ATTRIBUTION_URL };
    fs.writeFileSync(temporaryPointer, JSON.stringify(pointer, null, 2), { flag: "wx" });
    fs.renameSync(temporaryPointer, path.join(dir, "current.json"));
    installed = true;
    return pointer;
  } finally {
    fs.rmSync(temporaryPointer, { force: true });
    if (!installed) for (const file of created) try { fs.rmSync(file, { force: true }); } catch { /* a failed generation is never referenced */ }
  }
}

/** Single writer. Stale locks require explicit inspection; automatic unlink would race another writer. */
export async function withGeoUpdateLock(dir, run) {
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, "update.lock");
  let fd;
  try { fd = fs.openSync(lock, "wx"); }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw new Error("GeoIP update already running or stale update.lock exists; verify its recorded PID has exited before manually removing the lock");
  }
  if (fd === undefined) throw new Error("Could not acquire GeoIP update lock");
  try {
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    return await run();
  } finally { fs.closeSync(fd); fs.rmSync(lock, { force: true }); }
}
