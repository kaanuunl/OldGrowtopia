import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildGeoFile } from "../src/lib/geo/geoip-build.mjs";
import { securityEventForRole } from "../src/lib/security-network";

// tsx uses the project's preserve JSX setting; Next itself supplies its JSX runtime.
Object.assign(globalThis, { React });
async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ogt-security-render-"));
  process.env.GEO_DIR = dir;
  try {
    await buildGeoFile({ kind: "city", out: path.join(dir, "city.bin"), input: ["8.8.8.0,8.8.8.255,NA,US,California,Mountain View"] });
    await buildGeoFile({ kind: "asn", out: path.join(dir, "asn.bin"), input: ["8.8.8.0,8.8.8.255,15169,Google"] });
    fs.writeFileSync(path.join(dir, "current.json"), JSON.stringify({ city: "city.bin", asn: "asn.bin", month: "fixture" }));
    const { SecurityEventContext, SecurityGeoNote } = await import("../src/components/security-event-context");
    const event = { source: "game", kind: "PACKET_FLOOD", detail: "<script>attack()</script> [network ip=8.8.8.8 client_mac=aa:bb:cc:dd:ee:ff]" };
    const founder = renderToStaticMarkup(React.createElement(SecurityEventContext, { event: securityEventForRole(event, "DEVELOPER")!, locale: "tr" }));
    assert.match(founder, /8\.8\.8\.8/);
    assert.match(founder, /Mountain View/);
    assert.match(founder, /California/);
    assert.match(founder, /AS15169/);
    assert.match(founder, /istemcisinin beyanı/);
    assert.ok(!founder.includes("<script>"), "Event details must remain escaped");
    const staff = renderToStaticMarkup(React.createElement(SecurityEventContext, { event: securityEventForRole(event, "ADMIN")!, locale: "tr" }));
    for (const hidden of ["8.8.8.8", "aa:bb:cc", "Mountain View", "AS15169"]) assert.ok(!staff.includes(hidden));
    const missing = renderToStaticMarkup(React.createElement(SecurityEventContext, { event: securityEventForRole({ source: "vps", kind: "VPS_SERVICE_INSTALLED", detail: "A service was installed" }, "DEVELOPER")!, locale: "tr" }));
    assert.match(missing, /kaydedilmemiş/);
    const attribution = renderToStaticMarkup(React.createElement(SecurityGeoNote, { locale: "tr" }));
    assert.match(attribution, /https:\/\/db-ip.com/);
    console.log("security-context: real server render contains founder geography/MAC provenance, escapes detail, hides staff network fields, and handles missing data");
  } finally {
    // The shared reader holds files until process exit on Windows; release it explicitly in tests.
    const { closeGeoReader } = await import("../src/lib/geo/geoip.mjs");
    closeGeoReader();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
