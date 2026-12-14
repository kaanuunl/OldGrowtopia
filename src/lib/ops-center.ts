import "server-only";
import fs from "node:fs";
import path from "node:path";
import type { RowDataPacket } from "mysql2/promise";
import { gamePool } from "./game-db";
import { getCurrentUser } from "./auth";
import { isDeveloper } from "./roles";
import { eventNetwork, type SecurityNetwork } from "./security-network";

/*
  SECURITY CENTER AND LOGS (founder only).

  The ops monitor (docker/ogt-monitor.py on the Ubuntu VPS; scripts/ops-monitor.mjs on Windows) writes the
  VPS/system picture into `ops_status`, minute counters into `ops_metrics`,
  notable findings into `security_events` (source "vps"/"system") and every
  line into logs/<game|site|system|vps>/<day>.log. This file only reads.
*/

export const OPS_SOURCES = ["vps", "site", "game", "system"] as const;
export type OpsSource = (typeof OPS_SOURCES)[number];
type Severity = "HIGH" | "MEDIUM" | "INFO";

/** Findings that mean "the server or a staff account may be in someone else's hands". */
export const BREACH_KINDS = [
  "VPS_RDP_LOGIN_NEW_ADDRESS", "VPS_SSH_LOGIN_NEW_ADDRESS", "VPS_ACCOUNT_CHANGED", "VPS_SECURITY_LOG_CLEARED", "VPS_SERVICE_INSTALLED",
  "VPS_TASK_CREATED", "VPS_AUDIT_POLICY_CHANGED", "VPS_MALWARE_DETECTED", "VPS_DEFENDER_WEAKENED",
  "SITE_STAFF_NEW_ADDRESS", "SITE_GAME_TOKEN_INJECTION",
] as const;

export type OpsProtection = {
  defender?: { realtime: boolean; antivirus: boolean; tamper: boolean; signaturesAgeDays: number | null };
  firewall?: { name: string; on: boolean }[];
  guard?: { installed: boolean; state: string };
  rdp?: { enabled: boolean; nla: boolean; port: number };
};
export type OpsProcess = { name: string; status: string; restarts: number; cpu: number; memoryMb: number };
export type OpsResources = { cpu: number; memUsed: number; memTotalGb: number; diskFreeGb: number | null; diskTotalGb: number | null; uptimeHours: number };
export type OpsBreach = { id: string; source: string; kind: string; detail: string; actor?: string; growid?: string; occurred_at: number; status: string; network: SecurityNetwork };
export type OpsOverview = {
  available: boolean;
  monitorAt: number | null;
  protection: OpsProtection | null;
  blockedAddresses: number;
  resources: OpsResources | null;
  processes: OpsProcess[];
  rdpHourly: { hour: number; count: number }[];
  rdp24h: number;
  counts: Record<OpsSource, Record<Severity, number>>;
  breaches: OpsBreach[];
};

const emptyCounts = () => Object.fromEntries(OPS_SOURCES.map((s) => [s, { HIGH: 0, MEDIUM: 0, INFO: 0 }])) as OpsOverview["counts"];

export async function opsOverview(): Promise<OpsOverview> {
  const now = Math.floor(Date.now() / 1000);
  const firstHour = Math.floor(now / 3600) - 23;
  const result: OpsOverview = {
    available: false, monitorAt: null, protection: null, blockedAddresses: 0, resources: null, processes: [],
    rdpHourly: Array.from({ length: 24 }, (_, i) => ({ hour: firstHour + i, count: 0 })), rdp24h: 0,
    counts: emptyCounts(), breaches: [],
  };
  if (!isDeveloper((await getCurrentUser())?.role)) return result;
  const pool = gamePool();
  try {
    const [counts] = await pool.query<RowDataPacket[]>(
      "SELECT source, severity, COUNT(*) n FROM security_events WHERE occurred_at >= ? GROUP BY source, severity", [now - 86400]);
    for (const row of counts) {
      const source = String(row.source) as OpsSource, severity = String(row.severity) as Severity;
      if (result.counts[source] && severity in result.counts[source]) result.counts[source][severity] = Number(row.n);
    }
    const [breaches] = await pool.query<RowDataPacket[]>(
      `SELECT id, source, kind, detail, actor, growid, occurred_at, status FROM security_events
       WHERE kind IN (${BREACH_KINDS.map(() => "?").join(",")}) AND status = 'OPEN' AND occurred_at >= ?
       ORDER BY id DESC LIMIT 20`, [...BREACH_KINDS, now - 14 * 86400]);
    result.breaches = breaches.map((b) => ({ id: String(b.id), source: String(b.source), kind: String(b.kind), detail: String(b.detail), actor: String(b.actor), growid: String(b.growid), occurred_at: Number(b.occurred_at), status: String(b.status), network: eventNetwork({ source: String(b.source), detail: String(b.detail) }) }));
    result.available = true;
  } catch { return result; }

  // The monitor's tables exist once it has run; until then the counts above still show.
  try {
    const [status] = await pool.query<RowDataPacket[]>("SELECT name, value FROM ops_status");
    const byName = new Map(status.map((r) => [String(r.name), r.value as string]));
    const parse = <T,>(name: string): T | null => { try { return byName.has(name) ? JSON.parse(byName.get(name)!) as T : null; } catch { return null; } };
    const monitor = parse<{ at: number }>("monitor");
    const vps = parse<{ protection: OpsProtection | null; blockedAddresses: number }>("vps");
    result.monitorAt = monitor?.at ?? null;
    result.protection = vps?.protection ?? null;
    result.blockedAddresses = Number(vps?.blockedAddresses ?? 0);
    result.resources = parse<OpsResources>("resources");
    result.processes = parse<OpsProcess[]>("processes") ?? [];
    const [hours] = await pool.query<RowDataPacket[]>(
      "SELECT FLOOR(at / 3600) h, SUM(value) n FROM ops_metrics WHERE kind = 'rdp_failed' AND at >= ? GROUP BY h", [firstHour * 3600]);
    for (const row of hours) {
      const slot = result.rdpHourly.find((x) => x.hour === Number(row.h));
      if (slot) slot.count = Number(row.n);
    }
    result.rdp24h = result.rdpHourly.reduce((sum, x) => sum + x.count, 0);
  } catch { /* monitor not installed yet */ }
  return result;
}

/* ------------------------------------------------------------------ */
/* Logs                                                                */
/* ------------------------------------------------------------------ */

export const LOG_CATEGORIES = ["game", "site", "system", "vps"] as const;
export type LogCategory = (typeof LOG_CATEGORIES)[number];
const LOG_ROOT = path.join(process.cwd(), "logs");
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isLogCategory(value: string): value is LogCategory {
  return (LOG_CATEGORIES as readonly string[]).includes(value);
}

/** The file of one category and day - only names the monitor itself writes can come out of here. */
export function logFile(category: string, day: string): string | null {
  if (!isLogCategory(category) || !DAY.test(day)) return null;
  const file = path.join(LOG_ROOT, category, `${day}.log`);
  return fs.existsSync(file) ? file : null;
}

/** Days with a log, newest first. */
export function logDays(category: LogCategory): string[] {
  try {
    return fs.readdirSync(path.join(LOG_ROOT, category))
      .map((n) => n.match(/^(\d{4}-\d{2}-\d{2})\.log$/)?.[1]).filter((d): d is string => Boolean(d))
      .sort().reverse();
  } catch { return []; }
}

/** The last `limit` lines of a day that contain `q` (case-insensitive); large files are read from their last 16 MB. */
export function readLog(category: LogCategory, day: string, q = "", limit = 400): { lines: string[]; total: number } {
  const file = logFile(category, day);
  if (!file) return { lines: [], total: 0 };
  const size = fs.statSync(file).size;
  const window = 16 * 1024 * 1024;
  const fd = fs.openSync(file, "r");
  let text: string;
  try {
    const length = Math.min(size, window);
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, size - length);
    text = buf.toString("utf8");
    if (size > window) text = text.slice(text.indexOf("\n") + 1); // @note drop the cut first line
  } finally { fs.closeSync(fd); }
  const all = text.split(/\r?\n/).filter(Boolean);
  const needle = q.trim().toLowerCase().slice(0, 100);
  const matching = needle ? all.filter((l) => l.toLowerCase().includes(needle)) : all;
  return { lines: matching.slice(-limit), total: matching.length };
}
