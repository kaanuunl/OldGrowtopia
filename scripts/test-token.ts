/** Verifies the signature and the lifetime of the login token. */
import {
  TOKEN_MAX_AGE_MS,
  signToken,
  verifyLoginToken,
} from "../game/token";

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

const SECRET = "test-gizli-anahtar";

/** Exactly the same format as the token the site side produces. */
function mint(
  growId: string,
  userId: string,
  at: number,
  secret = SECRET,
  original = "requestedName%7C%0Af%7C1%0Aprotocol%7C225",
) {
  const payload = [original, `growId|${growId}`, `userId|${userId}`, `at|${at}`].join("\n");
  return Buffer.from(`${payload}\nsig|${signToken(payload, secret)}`, "utf8").toString("base64");
}

function main() {
  const now = Date.now();

  console.log("Valid token");
  const good = verifyLoginToken(mint("Founder", "u1", now), SECRET, now);
  check("The token decodes", good !== null);
  check("GrowID is read", good?.growId === "Founder", String(good?.growId));
  check("User ID is read", good?.userId === "u1", String(good?.userId));

  console.log("\nThe client's own data");
  // The raw data is a single URL-encoded line; the %7C inside it must not be taken for a field separator.
  const withRaw = verifyLoginToken(mint("Founder", "u1", now), SECRET, now);
  check("A URL-encoded line is not read as a field", withRaw?.growId === "Founder");

  console.log("\nForgery");
  check("An unsigned token is rejected",
    verifyLoginToken(
      Buffer.from("growId|admin\nuserId|u1\nat|" + now, "utf8").toString("base64"),
      SECRET,
      now,
    ) === null);

  check("One signed with another key is rejected",
    verifyLoginToken(mint("Founder", "u1", now, "baska-anahtar"), SECRET, now) === null);

  // If the GrowID is changed while the signature is kept, the signature does not match
  const tampered = Buffer.from(
    Buffer.from(mint("Founder", "u1", now), "base64")
      .toString("utf8")
      .replace("growId|Founder", "growId|admin"),
    "utf8",
  ).toString("base64");
  check("A token with altered content is rejected",
    verifyLoginToken(tampered, SECRET, now) === null);

  check("An empty token is rejected", verifyLoginToken("", SECRET, now) === null);
  check("Broken base64 is rejected", verifyLoginToken("!!!bozuk!!!", SECRET, now) === null);
  check("Rejected when there is no key", verifyLoginToken(mint("Founder", "u1", now), "", now) === null);

  console.log("\nLifetime");
  check("A new token is accepted",
    verifyLoginToken(mint("Founder", "u1", now - 60_000), SECRET, now) !== null);
  check("An expired one is rejected",
    verifyLoginToken(mint("Founder", "u1", now - TOKEN_MAX_AGE_MS - 1000), SECRET, now) === null);
  check("A future-dated one is rejected",
    verifyLoginToken(mint("Founder", "u1", now + 10 * 60_000), SECRET, now) === null);
  check("A small clock difference is tolerated",
    verifyLoginToken(mint("Founder", "u1", now + 5_000), SECRET, now) !== null);

  console.log("\nMissing field");
  const noGrowId = (() => {
    const payload = `userId|u1\nat|${now}`;
    return Buffer.from(`${payload}\nsig|${signToken(payload, SECRET)}`, "utf8").toString("base64");
  })();
  check("A token without a GrowID is rejected", verifyLoginToken(noGrowId, SECRET, now) === null);

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
