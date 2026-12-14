import "server-only";
import crypto from "node:crypto";

/**
 * Keeping sensitive fields encrypted in the database.
 *
 * AES-256-GCM is used: it gives both confidentiality and integrity (tampered
 * data does not decrypt, it throws). The key is the ENCRYPTION_KEY value in .env.
 *
 * Format: enc:v1:<iv-base64>:<tag-base64>:<ciphertext-base64>
 * Thanks to this prefix, encrypted and plain text can coexist in the same
 * column; existing records can be migrated gradually without breaking.
 *
 * WHAT IS ENCRYPTED: personal data such as email.
 * WHAT IS NOT ENCRYPTED: passwords (these are HASHED with bcrypt, not reversible) and
 * fields that need lookup/sorting (GrowID, item name, etc.).
 */

const PREFIX = "enc:v1:";
const ALGO = "aes-256-gcm";

let cachedKey: Buffer | null = null;

function getKey(): Buffer | null {
  if (cachedKey) return cachedKey;

  const raw = process.env.ENCRYPTION_KEY;
  if (!raw) return null;

  // A 64-character hex or base64 value is accepted
  let key: Buffer;
  if (/^[0-9a-f]{64}$/i.test(raw)) key = Buffer.from(raw, "hex");
  else key = Buffer.from(raw, "base64");

  if (key.length !== 32) {
    throw new Error(
      "ENCRYPTION_KEY must be 32 bytes (64 hex characters). Generate one with: openssl rand -hex 32",
    );
  }

  cachedKey = key;
  return key;
}

/** Is encryption configured? */
export function isEncryptionEnabled() {
  return getKey() !== null;
}

export function isEncrypted(value: string | null | undefined) {
  return typeof value === "string" && value.startsWith(PREFIX);
}

/** Encrypts plain text. If there is no key it returns the text as is. */
export function encrypt(plain: string | null | undefined): string | null {
  if (plain === null || plain === undefined || plain === "") return plain ?? null;
  if (isEncrypted(plain)) return plain;

  const key = getKey();
  if (!key) return plain;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${data.toString("base64")}`;
}

/** Decrypts encrypted text. If it is not encrypted it returns it as is. */
export function decrypt(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return value ?? null;
  if (!isEncrypted(value)) return value;

  const key = getKey();
  if (!key) return null; // encrypted but no key - unreadable

  try {
    const [, , ivB64, tagB64, dataB64] = value.split(":");
    const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    // Tampered with or wrong key
    return null;
  }
}

/**
 * Deterministic fingerprint so that equality lookups can be done on an encrypted field.
 * HMAC-SHA256 is used; the same input gives the same output but it cannot be reversed.
 */
export function blindIndex(value: string): string {
  const key = getKey();
  const normalized = value.trim().toLowerCase();
  if (!key) return crypto.createHash("sha256").update(normalized).digest("hex");
  return crypto.createHmac("sha256", key).update(normalized).digest("hex");
}
