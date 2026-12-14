/** Configuration contract: no device certificates, interception or trust changes. */
import assert from "node:assert/strict";
import { CLIENT_IDS, CONFIGS, GT_DOMAINS } from "../src/lib/client-configs";

let passed = 0;
for (const id of CLIENT_IDS) {
  const profile = CONFIGS[id].body("203.0.113.10");
  assert(!/\[MITM\]|\[URL Rewrite\]|ca-p12\s*=|ca-passphrase\s*=|skip-server-cert-verify\s*=/i.test(profile), `${id}: device trust must not change`);
  passed++;
  for (const domain of GT_DOMAINS) {
    const mapping = id === "hosts" ? `203.0.113.10  ${domain}` : id === "quantumult" ? `address=/${domain}/203.0.113.10` : `${domain} = 203.0.113.10`;
    assert(profile.includes(mapping), `${id}: missing discovery mapping ${domain}`);
    passed++;
  }
  assert(!/^.*(?:login\.growtopiagame\.com|oldgrowtopia\.com)\s*=\s*91\.151\.89\.24/m.test(profile), `${id}: publicly trusted login must use its own DNS`);
  passed++;
}

const profile = CONFIGS.surge.body("203.0.113.10");
const rules = profile.split("[Rule]\n")[1]?.split(/\n\[/, 1)[0].split("\n").map(line => line.trim()).filter(line => line && !line.startsWith("//"));
assert(rules, "Surge requires a rule list"); passed++;
assert.equal(rules.at(-1), "FINAL,DIRECT"); passed++;
assert(rules.includes("IP-CIDR,203.0.113.10/32,DIRECT,no-resolve")); passed++;
assert(profile.includes("udp-policy-not-supported-behaviour = DIRECT")); passed++;
assert(!CONFIGS.surge.body("game.example.com").includes("IP-CIDR,game.example.com")); passed++;
async function discoveryContract() {
  // The production native ENet host uses usingNewPacketForServer=true.
  // Exercise the real HTTP adapter: its response must select that wire format.
  process.env.GAME_MAINTENANCE = "0";
  const { POST } = await import("../src/app/growtopia/server_data.php/route");
  const response = await POST(new Request("http://localhost/growtopia/server_data.php", { method: "POST" }));
  const body = await response.text();
  assert.equal(response.status, 200); passed++;
  assert(body.split("\n").includes("type2|1"), "Discovery must match the native server's new ENet format"); passed++;
  assert(body.endsWith("RTENDMARKERBS1001")); passed++;
  console.log(`Result: ${passed} passed, 0 failed`);
}
discoveryContract().catch(error => { console.error(error); process.exitCode = 1; });
