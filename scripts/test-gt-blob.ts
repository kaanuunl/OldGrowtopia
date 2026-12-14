import { setClientField, readClientField } from "../src/lib/gt-blob";
import { clientInfo, verifyLoginToken, signToken } from "../game/token";

/**
 * The client block embedded in the login token.
 *
 * On a clean install the PC client sends the `tankIDName|` field EMPTY; if
 * we put it into the token as is, the client could not read which account it
 * had logged in with and went back to the login screen. On the phone the
 * same field came filled in from the previous login, so the problem was not
 * visible.
 */

let passed = 0;
let failed = 0;

function section(name: string) {
  console.log(`\n${name}`);
}

function ok(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`  + ${name}`);
  } else {
    failed++;
    console.log(`  - ${name}${detail ? ` (${detail})` : ""}`);
  }
}

/** The block a real PC client sent - taken verbatim from the log. */
const PC_BLOB =
  "tankIDName%7C%0AtankIDPass%7C%0ArequestedName%7C%0Af%7C1%0Aprotocol%7C225%0A" +
  "game%5Fversion%7C5%2E55%0Afz%7C25138168%0Acbits%7C0%0Aplayer%5Fage%7C25%0A" +
  "GDPR%7C1%0AFCMToken%7C%0Acategory%7C%5F%2D5100%0AtotalPlaytime%7C0%0A" +
  "klv%7C11ebd4f51ad5919a1d8aae38007ce57aa3d4db4d0ce3ec91b014b0499913a4e2%0A" +
  "hash2%7C1746020323%0Ameta%7Clocalhost%0Afhash%7C%2D716928004%0A" +
  "rid%7C026E7C4D0057C1E008C20AD8010D92E2%0AplatformID%7C0%2C1%2C1%0A" +
  "deviceVersion%7C0%0Acountry%7Ctr%0Ahash%7C%2D305319022%0Awk%7CNONE0";

section("Encoded block");
{
  ok("empty field is read", readClientField(PC_BLOB, "tankIDName") === "");
  ok("filled field is read", readClientField(PC_BLOB, "country") === "tr");
  ok("escaped value is decoded", readClientField(PC_BLOB, "game_version") === "5.55");
  ok("missing field is null", readClientField(PC_BLOB, "yokBoyleBirSey") === null);

  const filled = setClientField(PC_BLOB, "tankIDName", "Founder");
  ok("account name was written", readClientField(filled, "tankIDName") === "Founder");

  /*
    The most important rule: the rest of the block is NOT TOUCHED. Had we
    decoded and re-encoded it, the client's own escaping would break - it
    escapes dots and hyphens too (`5%2E55`, `%2D716928004`).
  */
  ok("escapes were preserved", filled.includes("game%5Fversion%7C5%2E55"));
  ok("negative number escape was preserved", filled.includes("fhash%7C%2D716928004"));
  ok("comma field was preserved", filled.includes("platformID%7C0%2C1%2C1"));
  ok("line count did not change", filled.split("%0A").length === PC_BLOB.split("%0A").length);
  ok("only one field changed", filled.replace("tankIDName%7CFounder", "tankIDName%7C") === PC_BLOB);

  const both = setClientField(filled, "requestedName", "Founder");
  ok("the second field was written too", readClientField(both, "requestedName") === "Founder");
  ok("the first was not broken", readClientField(both, "tankIDName") === "Founder");

  const added = setClientField(PC_BLOB, "yeniAlan", "deger");
  ok("a missing field is appended at the end", readClientField(added, "yeniAlan") === "deger");
  ok("appending does not break the others", added.startsWith(PC_BLOB));

  ok("the password field is not touched", readClientField(both, "tankIDPass") === "");
}

section("Block without encoding");
{
  const raw = "tankIDName|\ntankIDPass|\nprotocol|225";
  const filled = setClientField(raw, "tankIDName", "Founder");
  ok("plain format is supported too", readClientField(filled, "tankIDName") === "Founder");
  ok("lines were preserved in plain format", filled === "tankIDName|Founder\ntankIDPass|\nprotocol|225");
}

section("The whole token");
{
  const secret = "test-gizli-anahtar";
  const growId = "Founder";

  let blob = setClientField(PC_BLOB, "tankIDName", growId);
  blob = setClientField(blob, "requestedName", growId);

  const payload = [blob, `growId|${growId}`, `userId|cmt6kljrq0000srxgm6o22o5n`, `at|${Date.now()}`].join("\n");
  const token = Buffer.from(`${payload}\nsig|${signToken(payload, secret)}`, "utf8").toString("base64");

  const verified = verifyLoginToken(token, secret);
  ok("signature verified", verified !== null);
  ok("GrowID was read", verified?.growId === growId);
  ok("userId was read", verified?.userId === "cmt6kljrq0000srxgm6o22o5n");

  /*
    The game server also reads the block for diagnostics - filling in the
    account name must not break that reading.
  */
  const info = clientInfo(token);
  ok("the game server can read the version", info.game_version === "5.55");
  ok("the game server can read the platform", info.platformID === "0,1,1");
  ok("the game server can read the country", info.country === "tr");
  ok("the game server sees the account name", info.tankIDName === growId);

  /*
    The block is INSIDE the signature: if it is changed the signature does
    not match. Someone who gets hold of the token cannot change the account
    name and pass as somebody else.
  */
  const tampered = Buffer.from(
    Buffer.from(token, "base64").toString("utf8").replace("growId|Founder", "growId|admin"),
    "utf8",
  ).toString("base64");
  ok("a tampered token is rejected", verifyLoginToken(tampered, secret) === null);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
