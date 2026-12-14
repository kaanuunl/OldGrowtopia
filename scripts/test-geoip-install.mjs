import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { installGeoGeneration, withGeoUpdateLock } from "../src/lib/geo/geoip-install.mjs";
import { createGeoReader } from "../src/lib/geo/geoip.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ogt-geo-install-"));
try {
  const options = { dir, month: "2026-10", inputs: { city: ["8.8.8.0,8.8.8.255,NA,US,California,Mountain View"], asn: ["8.8.8.0,8.8.8.255,15169,Google"] } };
  const first = await withGeoUpdateLock(dir, () => installGeoGeneration(options));
  const reader = createGeoReader(dir);
  try {
    assert.equal(reader.lookup("8.8.8.8").country, "US");
    const original = fs.readFileSync(path.join(dir, "current.json"), "utf8");
    await assert.rejects(withGeoUpdateLock(dir, () => installGeoGeneration({ ...options, inputs: { ...options.inputs, asn: ["invalid"] } })), /invalid/);
    assert.equal(fs.readFileSync(path.join(dir, "current.json"), "utf8"), original, "Failed generation must preserve pointer");
    const next = await withGeoUpdateLock(dir, () => installGeoGeneration(options));
    assert.notEqual(next.city, first.city, "Forced same-month update must not overwrite an open Windows file");
    assert.equal(reader.lookup("8.8.8.8").country, "US", "Existing readers remain valid");
    await withGeoUpdateLock(dir, async () => {
      await assert.rejects(withGeoUpdateLock(dir, async () => {}), /already running/);
    });
    assert.ok(!fs.existsSync(path.join(dir, "update.lock")));
    fs.writeFileSync(path.join(dir, "update.lock"), JSON.stringify({ pid: 999999999 }));
    await assert.rejects(withGeoUpdateLock(dir, async () => {}), /stale/);
    assert.ok(fs.existsSync(path.join(dir, "update.lock")), "Never auto-delete a stale lock and race a newly started writer");
    console.log("geoip-install: atomic generations, failure rollback, open-reader continuity and concurrent update lock passed");
  } finally { reader.close(); }
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
