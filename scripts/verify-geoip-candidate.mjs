import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createGeoReader, openGeoFile } from "../src/lib/geo/geoip.mjs";

const candidate = path.resolve(process.argv[2] || ".cache/vps-setup/geoip-v2-candidate");
const pointer = JSON.parse(fs.readFileSync(path.join(candidate, "current.json"), "utf8"));
assert.equal(pointer.format, 2);
async function hash(file) {
  const h = createHash("sha256");
  for await (const part of fs.createReadStream(file)) h.update(part);
  return h.digest("hex");
}
const records = {};
for (const kind of ["city", "asn"]) {
  assert.match(pointer[kind], /^dbip-(city|asn)-\d{4}-\d{2}-[a-f0-9-]+\.bin$/);
  const file = path.join(candidate, pointer[kind]), g = openGeoFile(file);
  try {
    assert.equal(g.v6Size, 20);
    records[kind] = { filename: pointer[kind], v4Ranges: g.v4Count, v6Ranges: g.v6Count, bytes: fs.statSync(file).size, sha256: await hash(file) };
  } finally { fs.closeSync(g.fd); }
}
const reader = createGeoReader(candidate);
try {
  const probes = ["8.8.8.8", "1.1.1.1", "2001:4860:4860::8888"].map((ip) => reader.lookup(ip));
  assert.equal(probes[0].country, "US");
  assert.equal(probes[0].asn, "AS15169");
  assert.equal(probes[1].asn, "AS13335");
  assert.equal(probes[2].asn, "AS15169");
  assert.match(probes[2].country, /^[A-Z]{2}$/); // Anycast country is the publisher's assignment, not a fixed US assertion.
  assert.equal(reader.lookup("192.168.1.1").country, null);
  assert.equal(reader.lookup("::1").private, true);
  assert.equal(reader.lookup("::ffff:808:808").asn, "AS15169");
  const sources = [];
  for (const kind of ["city", "asn"]) {
    const filename = `dbip-${kind}-lite-${pointer.month}.csv.gz`;
    sources.push({ url: `https://download.db-ip.com/free/${filename}`, sha256: await hash(path.join(candidate, "download", filename)) });
  }
  const report = { verifiedAt: new Date().toISOString(), candidate, pointer, records, sources, probes,
    checks: ["Both source databases built with zero malformed/overlapping rows", "All range starts sorted during install verification", "v2 exact128-bit IPv6 records", "Known public ASN probes", "Private/mapped-address handling", "Geolocation queries offline; only full public databases downloaded"],
    productionActivated: false };
  fs.writeFileSync(path.join(candidate, "verified.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ verified: true, cityRanges: records.city.v4Ranges + records.city.v6Ranges, asnRanges: records.asn.v4Ranges + records.asn.v6Ranges, googleIpv6Country: probes[2].country, productionActivated: false }));
} finally { reader.close(); }
