/**
 * The Growtopia client's own info block.
 *
 * When the client opens the login screen it sends its state as `key|value`
 * lines - but it makes the body a URL-ENCODED SINGLE LINE:
 *
 *     tankIDName%7C%0AtankIDPass%7C%0Agame%5Fversion%7C5%2E55
 *     (%7C = "|", %0A = line break)
 *
 * Note: THE KEYS ARE ESCAPED TOO. `game_version` is written as
 * `game%5Fversion` in the block - the client also escapes underscore, dot
 * and hyphen, which `encodeURIComponent` does not. So key comparison is done
 * on the decoded form, while when writing, the client's own spelling of the
 * key text is left untouched.
 *
 * After login is verified the account name is written into this block and
 * the block is put into the token as is; the client stores the token and
 * sends it back the next time it opens, and reads from there which account
 * it entered with.
 */

/** Is the block URL-encoded, or plain `key|value`? */
function isEncoded(blob: string): boolean {
  return blob.includes("%7C") || blob.includes("%7c");
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Splits a line into key and value; null if there is no separator. */
function splitLine(line: string, encoded: boolean) {
  const marker = encoded ? "%7C" : "|";
  const at = encoded ? line.toUpperCase().indexOf(marker) : line.indexOf(marker);
  if (at <= 0) return null;

  const keyRaw = line.slice(0, at);
  return {
    keyRaw,
    key: encoded ? decode(keyRaw) : keyRaw,
    value: line.slice(at + marker.length),
  };
}

/**
 * Changes a field inside the block, or appends it at the end if it is missing.
 *
 * Only the VALUE is written; the key's own spelling and the rest of the block
 * are preserved byte for byte. Decoding the block and re-encoding it is
 * tempting but wrong: the client's escaping style would be broken and the
 * token would look foreign to its own client.
 */
export function setClientField(blob: string, key: string, value: string): string {
  const encoded = isEncoded(blob);
  const sep = encoded ? "%0A" : "\n";
  const marker = encoded ? "%7C" : "|";
  const wanted = key.toLowerCase();
  const val = encoded ? encodeURIComponent(value) : value;

  let found = false;

  const lines = blob.split(encoded ? /%0a/i : "\n").map((line) => {
    const parsed = splitLine(line, encoded);
    if (!parsed || parsed.key.toLowerCase() !== wanted) return line;
    found = true;
    return parsed.keyRaw + marker + val;
  });

  if (!found) {
    lines.push((encoded ? encodeURIComponent(key) : key) + marker + val);
  }

  return lines.join(sep);
}

/**
 * Reads a field in the block.
 *
 * Only for diagnostics and tests; NOT USED for authorization - the block
 * comes from the client and is not signed.
 */
export function readClientField(blob: string, key: string): string | null {
  const encoded = isEncoded(blob);
  const sep = encoded ? "%0A" : "\n";
  const wanted = key.toLowerCase();

  for (const line of blob.split(encoded ? /%0a/i : "\n")) {
    const parsed = splitLine(line, encoded);
    if (!parsed || parsed.key.toLowerCase() !== wanted) continue;
    return encoded ? decode(parsed.value) : parsed.value;
  }

  return null;
}
