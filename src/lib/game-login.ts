import "server-only";
import { signToken } from "../../game/token";
import { setClientField } from "@/lib/gt-blob";

/** The login metadata is untrusted even after the password was checked. */
export class GameClientDataError extends Error {
  constructor(public readonly injection = false) {
    super(injection ? "Reserved account fields in client metadata." : "Invalid client metadata.");
    this.name = "GameClientDataError";
  }
}

const MAX_CLIENT_DATA_BYTES = 8192;
const AUTHORITY = new Set(["growid", "userid", "role", "at", "sig", "sessionversion"]);

export function sanitizeClientData(clientData: string, growId: string): string {
  if (!clientData) return "";
  const base64 = clientData.trim().replace(/ /g, "+");
  if (base64.length > Math.ceil(MAX_CLIENT_DATA_BYTES / 3) * 4 || !/^[a-zA-Z0-9+/]*={0,2}$/.test(base64)) throw new GameClientDataError();
  let original = Buffer.from(base64, "base64").toString("utf8").trim();
  if (Buffer.byteLength(original) > MAX_CLIENT_DATA_BYTES || /[\u0000-\u0008\u000b-\u001f\u007f\ufffd]/.test(original)) throw new GameClientDataError();
  // Inspect raw and escaped layouts. Preserve the official client's exact
  // escaping in the returned blob; only its display identity/password change.
  let inspected = original;
  for (let i = 0; i < 3; i++) {
    for (const line of inspected.split(/[\r\n]/)) {
      const key = line.slice(0, line.indexOf("|")).trim().toLowerCase();
      if (line.includes("|") && AUTHORITY.has(key)) throw new GameClientDataError(true);
    }
    let decoded: string;
    try { decoded = decodeURIComponent(inspected); } catch { throw new GameClientDataError(); }
    if (decoded === inspected) break;
    inspected = decoded;
  }
  original = setClientField(original, "tankIDName", growId);
  original = setClientField(original, "requestedName", growId);
  original = setClientField(original, "tankIDPass", "");
  return original;
}

/**
 * The signed login token given to the game client.
 *
 * Login (`/player/growid/login/validate`) and the "remember me" refresh
 * (`/player/growid/validate/checktoken`) produce the SAME token; the game
 * server verifies the signature with AUTH_SECRET.
 *
 * @param clientData the raw block the client sent (base64)
 */
export function issueGameToken(
  user: { id: string; growId: string; role: string; sessionVersion?: number },
  clientData: string,
): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET is not configured.");
  if (!/^[A-Za-z0-9_]{3,18}$/.test(user.growId) || !/^[A-Za-z0-9_-]{1,128}$/.test(user.id) || !["PLAYER", "ADMIN", "DEVELOPER", "FOUNDER"].includes(user.role)) throw new Error("Invalid game account.");
  const original = sanitizeClientData(clientData, user.growId);

  const payload = [
    original,
    `growId|${user.growId}`,
    `userId|${user.id}`,
    /*
      The role travels in the token too.

      Authority is decided on the SITE but the game side needs to know it as well:
      name colour, chat colour, lock bypass and moderator flags depend on it.
      Since the token is signed, the player cannot raise their own role - the
      signature is verified with AUTH_SECRET.
    */
    `role|${user.role}`,
    `at|${Date.now()}`,
    `sessionVersion|${user.sessionVersion ?? 0}`,
  ]
    .filter(Boolean)
    .join("\n");

  // The signature is mandatory: the game server lets the player in with the GrowID in the token.
  // Unsigned, anyone could forge a token with any GrowID they like.
  const token = Buffer.from(`${payload}\nsig|${signToken(payload, secret)}`, "utf8").toString(
    "base64",
  );

  return token;
}

/**
 * JSON that stays inert when a browser renders it as HTML.
 *
 * The login answers go out as `text/html` (see below) and some carry staff
 * text, e.g. a ban reason. `<`, `>` and `&` become \u escapes: still the same
 * JSON to the game client, but a "reason" like `<script>` can no longer run on
 * the site's origin. Ordinary answers (base64 token, plain messages) contain
 * none of these characters and are byte-for-byte unchanged.
 */
export function htmlSafeJson(payload: Record<string, string>): string {
  return JSON.stringify(payload).replace(/[<>&]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/**
 * The response the client expects: a JSON body but `text/html`.
 *
 * The PC client's Chromium webview opens its own JSON viewer when `application/json`
 * arrives and cannot find the token (see validate/route.ts).
 */
export function loginResponse(payload: Record<string, string>): Response {
  const body = Buffer.from(htmlSafeJson(payload), "utf8");
  return new Response(new Uint8Array(body), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": String(body.length),
      "Cache-Control": "no-store",
    },
  });
}

/** A form field exactly as written in the body, not URL-decoded. */
function rawFormValue(body: string, name: string): string | undefined {
  for (const part of body.split("&")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq) === name) return part.slice(eq + 1);
  }
  return undefined;
}

/**
 * `clientData` as base64, whichever way it was sent.
 *
 * Tools send base64, but the game client sends its block itself: the same
 * URL-encoded single line it posts to the login screen (`%7C` = "|"). The
 * form reader decodes one level of that, so the line is picked from whichever
 * level still has the client's own escaping - that is the block the login
 * token holds too (dashboard/route.ts). Treating it as base64 failed every
 * refresh and sent the player back to the login screen.
 */
export function refreshClientData(fields: Record<string, string>, body: string): string {
  const parsed = fields.clientData ?? "";
  const repaired = parsed.trim().replace(/[\r\n]/g, "").replace(/ /g, "+");
  if (!repaired || /^[a-zA-Z0-9+/]+={0,2}$/.test(repaired)) return repaired;
  const raw = body.trim().startsWith("{") ? undefined : rawFormValue(body, "clientData");
  const encoded = (text: string | undefined) => !!text && /%7C/i.test(text) && !/%257C/i.test(text);
  const block = encoded(parsed) ? parsed : encoded(raw) ? raw! : parsed.replace(/\r\n?/g, "\n");
  return Buffer.from(block.trim(), "utf8").toString("base64");
}

/**
 * Fields from the request body - form, JSON or plain text depending on the client.
 */
export async function readLoginBody(request: Request): Promise<Record<string, string>> {
  return (await readLoginForm(request)).fields;
}

/** readLoginBody() plus the body text itself, for fields that must be read as the client wrote them. */
export async function readLoginForm(request: Request): Promise<{ fields: Record<string, string>; text: string }> {
  if (Number(request.headers.get("content-length")) > 32768) throw new GameClientDataError();
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32768) { await reader.cancel(); throw new GameClientDataError(); }
      chunks.push(value);
    }
  }
  const text = Buffer.concat(chunks).toString("utf8");
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      return { fields: Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v ?? "")])), text };
    } catch {
      // If it is not JSON, try it as a form
    }
  }
  return { fields: Object.fromEntries(new URLSearchParams(text).entries()), text };
}
