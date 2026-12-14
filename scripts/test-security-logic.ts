/**
 * Tests the encryption and rate-limiting logic.
 * Runs in a Node environment; the "server-only" guard is nulled out for the test.
 */
import Module from "node:module";
import { loadEnv } from "./load-env";

loadEnv();

const originalRequire = Module.prototype.require;
// @ts-ignore - temporary patch for testing
Module.prototype.require = function (id: string, ...rest: unknown[]) {
  if (id === "server-only") return {};
  // @ts-ignore - delegate to the original signature
  return originalRequire.call(this, id, ...rest);
};

/* eslint-disable @typescript-eslint/no-require-imports */
const { encrypt, decrypt, blindIndex, isEncryptionEnabled, isEncrypted } = require("../src/lib/crypto");
const { rateLimit, resetRateLimit, LIMITS } = require("../src/lib/rate-limit");

let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; console.log(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ""}`); }
};

console.log("Encryption (AES-256-GCM)");
check("Encryption is on", isEncryptionEnabled());

const secret = "player@example.com";
const enc = encrypt(secret) as string;
check("Ciphertext differs from plain text", enc !== secret);
check("Ciphertext has a prefix", isEncrypted(enc));
check("Decrypted text equals the original", decrypt(enc) === secret);

const enc2 = encrypt(secret) as string;
check("The same input gives different ciphertext (random IV)", enc !== enc2);
check("Two different ciphertexts decrypt to the same value", decrypt(enc2) === secret);

const parts = enc.split(":");
const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3]}:${Buffer.from("tampered").toString("base64")}`;
check("Tampered data does not decrypt (GCM integrity)", decrypt(tampered) === null);

check("An empty value is safe", decrypt(null) === null && encrypt(null) === null);
check("Old unencrypted data comes back as is", decrypt("plain@text.com") === "plain@text.com");

console.log("\nBlind index (search on an encrypted field)");
const bi1 = blindIndex(secret) as string;
check("Case-insensitive, same index", bi1 === blindIndex("PLAYER@EXAMPLE.COM"));
check("A different email gives a different index", bi1 !== blindIndex("other@example.com"));
check("The index does not contain plain text", !bi1.includes("player") && !bi1.includes("example"));

console.log("\nRate limiting");
resetRateLimit("test:key");
let allowed = 0;
for (let i = 0; i < 10; i++) if (rateLimit("test:key", 5, 60_000, 60_000).ok) allowed++;
check("The limit is enforced (5 allowed)", allowed === 5, `allowed: ${allowed}`);

const blocked = rateLimit("test:key", 5, 60_000, 60_000);
check("Blocked when the limit is exceeded", !blocked.ok);
check("The wait time is reported", blocked.retryAfterSeconds > 0);

resetRateLimit("test:key");
check("Can be reset after a successful operation", rateLimit("test:key", 5, 60_000).ok);
resetRateLimit("test:other");
check("Keys are independent of each other", rateLimit("test:other", 1, 60_000).ok);

console.log("\nLimit settings");
check("Login limit is reasonable (<=10)", LIMITS.login.limit <= 10, String(LIMITS.login.limit));
check("Signup limit is reasonable (<=10)", LIMITS.register.limit <= 10, String(LIMITS.register.limit));
check("OTP send limit is reasonable (<=10)", LIMITS.otpSend.limit <= 10, String(LIMITS.otpSend.limit));

console.log(`\nResult: ${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
