import "server-only";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/**
 * BACKUPS - what the founder panel shows of, and asks from, the backup agent:
 * on the Ubuntu VPS `ogt backup` / `ogt requests` (docker/vps.sh), which see the
 * host's /opt/oldgrowtopia/backups; the site sees it read-only as data/backups,
 * with only requests/ writable.
 *
 * The site never restores anything itself: it writes a request signed with
 * AUTH_SECRET into data/backups/requests/, and the agent - which is also the
 * one that stops and starts the site - checks it and does the work.
 */
const BACKUPS = path.join(process.cwd(), "data", "backups");
const SETS = path.join(BACKUPS, "auto");
const BUILDS = path.join(BACKUPS, "builds");
const REQUESTS = path.join(BACKUPS, "requests");
const RESULTS = path.join(BACKUPS, "results");
const SET_ID = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z-(auto|manual|pre-restore)$/;
const REQUEST_ID = /^\d{13}-[0-9a-f]{16}$/;

export const RESTORE_PARTS = ["game", "site", "gamebuild", "sitebuild"] as const;
export type RestorePart = (typeof RESTORE_PARTS)[number];
export type BackupKind = "auto" | "manual" | "pre-restore";

export type BackupSet = {
  id: string;
  kind: BackupKind;
  createdAt: string;
  actor: string;
  gameBytes: number;
  siteBytes: number;
  totalBytes: number;
  siteUsers: number | null;
  gameBuild: { short: string; kept: boolean } | null;
  siteBuild: { dir: string; onDisk: boolean } | null;
};

type Manifest = {
  id: string; kind: BackupKind; createdAt: string; actor?: string; siteUsers?: number;
  files: Record<string, { size: number; sha256: string }>;
  gameBuild?: { file: string; sha256: string } | null;
  siteBuild?: { dir: string; buildId: string } | null;
};

function readJson<T>(file: string): T | null {
  try { return JSON.parse(fs.readFileSync(file, "utf8")) as T; } catch { return null; }
}

export function isBackupId(id: string): boolean {
  return SET_ID.test(id) && fs.existsSync(path.join(SETS, id, "manifest.json"));
}

export const DOWNLOAD_PARTS = { game: "game.sql.gz", site: "site.db.gz" } as const;
export type DownloadPart = keyof typeof DOWNLOAD_PARTS;

/** The file of one backup part, or null for anything that is not an existing backup file. */
export function backupFile(id: string, part: string): string | null {
  if (!isBackupId(id) || !(part in DOWNLOAD_PARTS)) return null;
  const file = path.join(SETS, id, DOWNLOAD_PARTS[part as DownloadPart]);
  return fs.existsSync(file) ? file : null;
}

export function listBackupSets(limit = 80): BackupSet[] {
  let names: string[] = [];
  try { names = fs.readdirSync(SETS).filter((n) => SET_ID.test(n)).sort().reverse(); } catch { return []; }
  const out: BackupSet[] = [];
  for (const id of names) {
    const m = readJson<Manifest>(path.join(SETS, id, "manifest.json"));
    if (!m || m.id !== id) continue;
    const size = (name: string) => m.files?.[name]?.size ?? 0;
    out.push({
      id, kind: m.kind, createdAt: m.createdAt, actor: m.actor ?? "",
      gameBytes: size("game.sql.gz"), siteBytes: size("site.db.gz"),
      totalBytes: Object.values(m.files ?? {}).reduce((a, f) => a + (f.size ?? 0), 0),
      siteUsers: typeof m.siteUsers === "number" ? m.siteUsers : null,
      gameBuild: m.gameBuild ? { short: m.gameBuild.sha256.slice(0, 10), kept: fs.existsSync(path.join(BUILDS, m.gameBuild.file)) } : null,
      siteBuild: m.siteBuild?.dir && /^\.next[A-Za-z0-9_.-]*$/.test(m.siteBuild.dir)
        ? { dir: m.siteBuild.dir, onDisk: fs.existsSync(path.join(process.cwd(), m.siteBuild.dir, "BUILD_ID")) } : null,
    });
    if (out.length >= limit) break;
  }
  return out;
}

export type BackupStatus = {
  reported: boolean;
  lastOk: number; lastId: string; lastError: string; running: string; nextAuto: number;
  totalBytes: number; freeBytes: number | null; pending: number;
};

export function backupStatus(): BackupStatus {
  const s = readJson<{ lastOk?: number; lastId?: string; lastError?: string; running?: string; nextAuto?: number }>(path.join(BACKUPS, "state.json"));
  let totalBytes = 0;
  const walk = (dir: string) => {
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else try { totalBytes += fs.statSync(p).size; } catch { /* vanished */ }
    }
  };
  walk(SETS);
  walk(BUILDS);
  let freeBytes: number | null = null;
  try { const st = fs.statfsSync(BACKUPS); freeBytes = st.bavail * st.bsize; } catch { /* unknown */ }
  return {
    reported: s !== null,
    lastOk: s?.lastOk ?? 0, lastId: s?.lastId ?? "", lastError: s?.lastError ?? "", running: s?.running ?? "", nextAuto: s?.nextAuto ?? 0,
    totalBytes, freeBytes, pending: pendingRequests(),
  };
}

function pendingRequests(): number {
  try { return fs.readdirSync(REQUESTS).filter((n) => n.endsWith(".json")).length; } catch { return 0; }
}

export type BackupResult = {
  id: string; action: string; status: string; by: string; backup: string; parts: string[]; safety: string;
  steps: { at: string; text: string }[]; updatedAt: string;
};

export function recentBackupResults(limit = 8): BackupResult[] {
  let names: string[] = [];
  try { names = fs.readdirSync(RESULTS).filter((n) => REQUEST_ID.test(n.replace(/\.json$/, ""))).sort().reverse().slice(0, limit); } catch { return []; }
  return names.map((n) => readJson<Partial<BackupResult>>(path.join(RESULTS, n))).filter(Boolean).map((r) => ({
    id: String(r!.id ?? ""), action: String(r!.action ?? ""), status: String(r!.status ?? ""), by: String(r!.by ?? ""),
    backup: String(r!.backup ?? ""), parts: Array.isArray(r!.parts) ? r!.parts.map(String) : [], safety: String(r!.safety ?? ""),
    steps: Array.isArray(r!.steps) ? r!.steps.slice(-12).map((s) => ({ at: String(s.at ?? ""), text: String(s.text ?? "") })) : [],
    updatedAt: String(r!.updatedAt ?? ""),
  }));
}

/** Is something queued or running? One job at a time. */
export function backupBusy(): boolean {
  const s = backupStatus();
  return s.pending > 0 || s.running !== "";
}

/** The signed text - scripts/ops-backup.mjs checks exactly the same. */
export function backupRequestText(r: { id: string; action: string; backup?: string; parts?: string[]; by: string; at: number }): string {
  return ["ogt-backup-request-v1", r.id, r.action, r.backup ?? "", (r.parts ?? []).join(","), r.by, String(r.at)].join("|");
}

export function writeBackupRequest(input: { action: "backup" | "restore"; backup?: string; parts?: RestorePart[]; by: string }): string {
  const secret = process.env.AUTH_SECRET ?? "";
  if (secret.length < 32) throw new Error("AUTH_SECRET is not configured.");
  const at = Date.now();
  const id = `${at}-${crypto.randomBytes(8).toString("hex")}`;
  const request = { id, action: input.action, backup: input.backup ?? "", parts: input.parts ?? [], by: input.by, at };
  const sig = crypto.createHmac("sha256", secret).update(backupRequestText(request)).digest("hex");
  fs.mkdirSync(REQUESTS, { recursive: true });
  const tmp = path.join(REQUESTS, `${id}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ ...request, sig }));
  fs.renameSync(tmp, path.join(REQUESTS, `${id}.json`));
  return id;
}
