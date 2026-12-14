import "server-only";
import type { RowDataPacket } from "mysql2/promise";
import { gamePool } from "./game-db";
import { db } from "./db";
import { getSetting, setSetting } from "./site-settings";
import { SECURITY_RULE_MODES, type SecurityRule, type SecurityRuleMode } from "./security-rules";
import { getCurrentUser } from "./auth";
import { isStaff, isDeveloper } from "./roles";
import { securityEventForRole, securitySearchColumns, withNetworkAddress, type SecurityNetwork } from "./security-network";

export type SecurityEvent = { id: string; source: string; kind: string; severity: string; growid: string; actor: string; world: string; detail: string; occurred_at: number; high_confidence: number; status: string; reviewer: string; review_note: string; network?: SecurityNetwork | null };
export type SecurityControl = { enabled: number; auto_ban: number; threshold: number; window_seconds: number; ban_seconds: number };
/** `infra`: the founder also sees the VPS/system findings of the ops monitor (server addresses, logons). */
export type EventFilter = { critical: boolean; source?: string; status?: string; q?: string; page: number; infra?: boolean };
export const EVENT_PAGE_SIZE = 40;

/**
 * Website detection rules. `mode` is only the default for a fresh game
 * database; the founder's choice in `security_rules` wins and is read per event.
 * `proven` decides whether "enforce" may be chosen at all: invalid form values
 * are ordinary mistakes as often as tampering, so that rule is review-only.
 */
const SITE_RULES = [
  { kind: "SITE_INVALID_REQUEST", mode: "review", proven: false, description: "Invalid website form values; typing mistakes and outdated forms look the same, so this is review only" },
  { kind: "SITE_FOREIGN_RESOURCE", mode: "review", proven: true, description: "Acted on another account's cart line, listing, ticket, message or notification; always denied. Stale pages after switching accounts can trigger it" },
  { kind: "SITE_PRIVILEGE_ESCALATION", mode: "review", proven: true, description: "Called a staff or founder action without that role; always denied. Stale pages after switching accounts can trigger it" },
  { kind: "SITE_GAME_TOKEN_INJECTION", mode: "enforce", proven: true, description: "Injected account identity or role fields into the game login payload" },
] satisfies Array<{ kind: string; mode: SecurityRuleMode; proven: boolean; description: string }>;

let siteRulesSeeded = false;
async function seedSiteSecurityRules() {
  if (siteRulesSeeded) return;
  for (const rule of SITE_RULES) {
    await gamePool().execute(
      "INSERT INTO security_rules(kind,mode,proven,description) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE proven=VALUES(proven),description=VALUES(description)",
      [rule.kind, rule.mode, Number(rule.proven), rule.description],
    );
  }
  siteRulesSeeded = true;
}

/** Preserve the founder's last mode during game DB downtime. Unknown evidence is review-only. */
export async function effectiveSiteSecurityRule(kind: string): Promise<{ mode: SecurityRuleMode; proven: boolean }> {
  const rule = SITE_RULES.find((candidate) => candidate.kind === kind);
  if (!rule) return { mode: "review", proven: false };
  const key = `security.rule.${kind}`;
  try {
    await seedSiteSecurityRules();
    const [rows] = await gamePool().execute<RowDataPacket[]>("SELECT mode FROM security_rules WHERE kind=?", [kind]);
    const mode = rows[0]?.mode as SecurityRuleMode;
    if (SECURITY_RULE_MODES.includes(mode)) {
      if ((await getSetting(key).catch(() => null)) !== mode) await setSetting(key, mode).catch(() => undefined);
      return { mode, proven: rule.proven };
    }
  } catch { /* Use the last known choice below. */ }
  const cached = await getSetting(key).catch(() => null) as SecurityRuleMode | null;
  // Until a policy can be read, recording for review is safer than an unconfirmed automatic ban.
  return { mode: cached && SECURITY_RULE_MODES.includes(cached) ? cached : "review", proven: rule.proven };
}

export async function securityRules(): Promise<{ available: boolean; rows: SecurityRule[] }> {
  try {
    await seedSiteSecurityRules();
    const [rows] = await gamePool().query<RowDataPacket[]>(
      "SELECT kind,mode,proven,description,updated_by,updated_at FROM security_rules ORDER BY proven DESC,kind",
    );
    return { available: true, rows: rows as SecurityRule[] };
  } catch { return { available: false, rows: [] }; }
}

export type SiteSecurityEventInput = {
  kind: string;
  critical?: boolean;
  /** Proven tampering: counts toward the automatic ban (see security-signals.ts). */
  highConfidence?: boolean;
  /** Site account the event belongs to; required for anything that may count toward a ban. */
  userId?: string;
  growId?: string;
  actor?: string;
  detail: string;
};

/**
 * Durable record of a site security event.
 *
 * Written to SQLite first (the game database may be offline) and forwarded to
 * MariaDB `security_events` by `flushSecurityEvents`. Never throws: a failed
 * audit write must not break the user's request.
 */
export async function recordSiteSecurityEvent(input: SiteSecurityEventInput) {
  let detail = input.detail;
  try {
    const { clientIp } = await import("./rate-limit");
    detail = withNetworkAddress(detail, await clientIp());
  } catch { /* Background jobs have no request; do not invent an address. */ }
  await db.securityOutbox.create({ data: {
    kind: input.kind.slice(0, 64), critical: input.critical ?? false, highConfidence: input.highConfidence ?? false,
    userId: (input.userId ?? "").slice(0, 64),
    growId: (input.growId ?? "").slice(0, 18), actor: (input.actor ?? "").slice(0, 64), detail: detail.slice(0, 768),
  } }).catch((err) => console.error("[security] event not recorded:", input.kind, err));
}

export async function securityEvents(f: EventFilter) {
  const viewer = await getCurrentUser();
  if (!viewer || !isStaff(viewer.role)) return { available: false, more: false, rows: [] as SecurityEvent[] };
  const infra = isDeveloper(viewer.role) && f.infra === true;
  await flushSecurityEvents();
  const page = Number.isFinite(f.page) ? Math.max(0, Math.min(10000, Math.floor(f.page))) : 0;
  const clauses = ["critical=?"], args: unknown[] = [f.critical ? 1 : 0];
  const sources = infra ? ["game", "site", "vps", "system"] : ["game", "site"];
  if (sources.includes(f.source ?? "")) { clauses.push("source=?"); args.push(f.source); }
  else if (!infra) clauses.push("source IN ('game','site')"); // @note infrastructure findings stay with the founder
  if (["OPEN", "RESOLVED", "DISMISSED"].includes(f.status ?? "")) { clauses.push("status=?"); args.push(f.status); }
  const q = (f.q ?? "").trim().slice(0, 64);
  if (q) {
    const columns = securitySearchColumns(viewer.role);
    clauses.push(`(${columns.map((column) => `LOCATE(?,${column})>0`).join(" OR ")})`);
    args.push(...columns.map(() => q));
  }
  try {
    const [rows] = await gamePool().query<RowDataPacket[]>(`SELECT * FROM security_events WHERE ${clauses.join(" AND ")} ORDER BY id DESC LIMIT ? OFFSET ?`, [...args, EVENT_PAGE_SIZE + 1, page * EVENT_PAGE_SIZE]);
    return { available: true, more: rows.length > EVENT_PAGE_SIZE, rows: (rows.slice(0, EVENT_PAGE_SIZE) as SecurityEvent[]).map((e) => securityEventForRole(e, viewer.role)).filter((e): e is NonNullable<typeof e> => e !== null) };
  } catch { return { available: false, more: false, rows: [] as SecurityEvent[] }; }
}

export async function securityControl(): Promise<SecurityControl | null> {
  try {
    const [rows] = await gamePool().query<RowDataPacket[]>("SELECT enabled,auto_ban,threshold,window_seconds,ban_seconds FROM security_control WHERE id=1");
    const row = (rows[0] as SecurityControl | undefined) ?? null;
    if (row) await rememberControl(row);
    return row;
  } catch { return null; }
}

/** Auto-ban policy in the shape the site uses, clamped exactly like the game server does. */
export type AutoBanPolicy = { enabled: boolean; autoBan: boolean; threshold: number; windowSeconds: number; banSeconds: number; source: "game-db" | "cached" | "default" };

const CONTROL_SETTING = "security.control";
/** Same defaults as the `security_control` table created by the game server. */
const DEFAULT_CONTROL: SecurityControl = { enabled: 1, auto_ban: 1, threshold: 3, window_seconds: 300, ban_seconds: 86400 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? Math.trunc(n) : lo));

function toPolicy(c: SecurityControl, source: AutoBanPolicy["source"]): AutoBanPolicy {
  return {
    enabled: Number(c.enabled) === 1,
    autoBan: Number(c.auto_ban) === 1,
    threshold: clamp(Number(c.threshold), 3, 20),
    windowSeconds: clamp(Number(c.window_seconds), 60, 3600),
    banSeconds: clamp(Number(c.ban_seconds), 3600, 604800),
    source,
  };
}

/** Keeps the last policy read from MariaDB so a game-database outage cannot switch the founder's settings. */
async function rememberControl(c: SecurityControl) {
  const value = JSON.stringify({ enabled: Number(c.enabled), auto_ban: Number(c.auto_ban), threshold: Number(c.threshold), window_seconds: Number(c.window_seconds), ban_seconds: Number(c.ban_seconds) });
  if ((await getSetting(CONTROL_SETTING).catch(() => null)) !== value) await setSetting(CONTROL_SETTING, value).catch(() => undefined);
}

/**
 * Policy used for site auto-bans: MariaDB first, then the last copy the site
 * saw, then the table defaults (a fresh install whose game DB never answered).
 */
export async function effectiveSecurityControl(): Promise<AutoBanPolicy> {
  const live = await securityControl();
  if (live) return toPolicy(live, "game-db");
  try {
    const cached = await getSetting(CONTROL_SETTING);
    if (cached) return toPolicy({ ...DEFAULT_CONTROL, ...(JSON.parse(cached) as Partial<SecurityControl>) }, "cached");
  } catch { /* fall through to the defaults */ }
  return toPolicy(DEFAULT_CONTROL, "default");
}

/** Website findings that mean a staff account may be in someone else's hands (Security Center). */
const SITE_BREACH_KINDS = new Set(["SITE_STAFF_NEW_ADDRESS"]);

// Site events use a durable SQLite outbox. A game database outage cannot erase
// payment evidence; INSERT IGNORE with event_key makes retries idempotent.
export async function flushSecurityEvents() {
  const pending = await db.securityOutbox.findMany({ where: { sentAt: null }, orderBy: { createdAt: "asc" }, take: 100 });
  for (const e of pending) {
    try {
      // Same severity scheme as the game: HIGH = proven tampering, INFO = critical audit, MEDIUM = needs review.
      // A possible breach is HIGH without counting toward any ban (high_confidence stays 0)
      const severity = e.highConfidence || SITE_BREACH_KINDS.has(e.kind) ? "HIGH" : e.critical ? "INFO" : "MEDIUM";
      await gamePool().execute("INSERT IGNORE INTO security_events(event_key,source,kind,severity,critical,growid,actor,detail,high_confidence,occurred_at) VALUES(?,'site',?,?,?,?,?,?,?,?)", [e.id, e.kind, severity, Number(e.critical), e.growId, e.actor, e.detail.slice(0,768), Number(e.highConfidence), Math.floor(e.createdAt.getTime()/1000)]);
      await db.securityOutbox.update({ where: { id: e.id }, data: { sentAt: new Date() } });
    } catch { break; }
  }
}
