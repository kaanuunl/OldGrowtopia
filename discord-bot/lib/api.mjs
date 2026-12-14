/**
 * THE SITE'S BOT API (src/app/api/discord/*).
 *
 * Every call carries the shared secret (`x-bot-secret`, BOT_API_SECRET); the
 * site answers a bare 404 without it. A call that fails (network, an answer
 * that is not JSON, a timeout) throws: the caller logs it and tries again on
 * its next round.
 */
export function createApi({ baseUrl = "http://site:3000", secret = "", fetchImpl = globalThis.fetch, timeoutMs = 10_000 } = {}) {
  const root = baseUrl.replace(/\/+$/, "");

  async function call(method, path, { query, body } = {}) {
    const url = new URL(root + path);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const res = await fetchImpl(url, {
      method,
      headers: { "x-bot-secret": secret, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    let data = null;
    try {
      data = JSON.parse(await res.text());
    } catch {
      data = null;
    }
    if (!data || typeof data !== "object") {
      throw new Error(res.status === 404 ? `site ${method} ${path}: 404 (is BOT_API_SECRET the same for the site and the bot?)` : `site ${method} ${path}: ${res.status} without JSON`);
    }
    return data;
  }

  return {
    link: (code, discordId, discordTag) => call("POST", "/api/discord/link", { body: { code, discordId, discordTag } }),
    unlink: (discordId) => call("POST", "/api/discord/unlink", { body: { discordId } }),
    member: (discordId) => call("GET", "/api/discord/member", { query: { discordId } }),
    members: () => call("GET", "/api/discord/members"),
    status: () => call("GET", "/api/discord/status"),
    profile: (growId) => call("GET", "/api/discord/profile", { query: { growId } }),
    world: (name) => call("GET", "/api/discord/world", { query: { name } }),
    price: (q) => call("GET", "/api/discord/price", { query: { q } }),
    online: () => call("GET", "/api/discord/online"),
    moderate: (input) => call("POST", "/api/discord/moderate", { body: input }),
    supportOpen: (input) => call("POST", "/api/discord/support/open", { body: input }),
    supportMessage: (input) => call("POST", "/api/discord/support/message", { body: input }),
    supportOutbox: () => call("GET", "/api/discord/support/outbox"),
    supportDelivered: (id, messageId) => call("POST", "/api/discord/support/delivered", { body: { id, messageId } }),
    supportDeleted: (threadId, by) => call("POST", "/api/discord/support/deleted", { body: { threadId, by } }),
    kicks: () => call("GET", "/api/discord/kicks"),
    kickDone: (id) => call("POST", "/api/discord/kicks", { body: { id } }),
  };
}
