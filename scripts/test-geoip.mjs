import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildGeoFile, verifyGeoFile } from '../src/lib/geo/geoip-build.mjs';
import { createGeoReader, normalizeIp, openGeoFile } from '../src/lib/geo/geoip.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ogt-geo-'));
try {
  await buildGeoFile({ kind: 'city', out: path.join(dir, 'fixture.bin'), input: [
    '8.8.8.0,8.8.8.255,NA,US,California,Mountain View',
    '9.0.0.0,9.0.0.1,EU,TR,Istanbul,Istanbul',
    '2001:4860:4860::1,2001:4860:4860::ff,NA,US,California,Mountain View',
    '2001:4860:4860::100,2001:4860:4860::1ff,NA,CA,Quebec,Montreal',
  ] });
  fs.writeFileSync(path.join(dir, 'current.json'), JSON.stringify({ month: 'fixture', city: 'fixture.bin' }));
  const reader = createGeoReader(dir);
  try {
    assert.equal(reader.lookup('2001:4860:4860::100').country, 'CA', 'IPv6 sub-/64 ranges must remain distinct');
    assert.equal(reader.lookup('2001:4860:4860::200').country, null, 'IPv6 gap must remain unknown');
    assert.equal(reader.lookup('8.8.9.0').country, null);
    assert.equal(reader.lookup('::ffff:8.8.8.8').country, 'US');
    assert.equal(reader.lookup('::ffff:808:808').country, 'US');
    assert.equal(normalizeIp('[2001:4860:4860::8888]'), '2001:4860:4860::8888');
    assert.equal(reader.lookup('192.168.1.1').private, true);
    assert.equal(reader.lookup('bad input'), null);
    verifyGeoFile(path.join(dir, 'fixture.bin'));
    const damaged = fs.readFileSync(path.join(dir, 'fixture.bin'));
    damaged.writeUInt32LE(1, 24);
    fs.writeFileSync(path.join(dir, 'damaged.bin'), damaged);
    assert.throws(() => openGeoFile(path.join(dir, 'damaged.bin')), /layout|offset|truncated/);
    console.log('geoip: IPv4, full IPv6 ranges, gaps, mapped IPv6 and corruption checks passed');
  } finally { reader.close(); }
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
