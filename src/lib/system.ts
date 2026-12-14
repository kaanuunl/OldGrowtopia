import "server-only";
import os from "node:os";
import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { performance } from "node:perf_hooks";
import { db } from "@/lib/db";

const run = promisify(execFile);

/* ------------------------------------------------------------------ */
/* CPU                                                                 */
/* ------------------------------------------------------------------ */

function cpuSnapshot() {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    for (const t of Object.values(cpu.times)) total += t;
    idle += cpu.times.idle;
  }
  return { idle, total };
}

/*
  CPU IS MEASURED IN THE BACKGROUND.

  It used to be that every request waited 200 ms and took two measurements:
  the management panel was delayed by ~230 ms on every open (other pages
  10-30 ms). Now it is measured in the background every 3 seconds and the
  request reads the last value instantly.
*/
const globalCpu = globalThis as unknown as { __cpuSample?: { usage: number; prev: ReturnType<typeof cpuSnapshot> } };

function sampleCpu() {
  const now = cpuSnapshot();
  const prev = globalCpu.__cpuSample?.prev ?? now;
  const idle = now.idle - prev.idle;
  const total = now.total - prev.total;
  const usage = total > 0 ? 1 - idle / total : globalCpu.__cpuSample?.usage ?? 0;
  globalCpu.__cpuSample = { usage, prev: now };
}

if (!globalCpu.__cpuSample) {
  sampleCpu();
  // unref: so the counter does not keep the process alive (build, tests)
  setInterval(sampleCpu, 3000).unref?.();
}

/** Instantaneous CPU usage (the last background measurement). */
export async function cpuUsage() {
  const usage = globalCpu.__cpuSample?.usage ?? 0;
  const cpus = os.cpus();
  return {
    percent: Math.max(0, Math.min(100, Math.round(usage * 1000) / 10)),
    cores: cpus.length,
    model: cpus[0]?.model?.trim() ?? "-",
    speedMhz: cpus[0]?.speed ?? 0,
    loadAvg: os.loadavg()[0], // Always 0 on Windows
  };
}

/* ------------------------------------------------------------------ */
/* Memory                                                              */
/* ------------------------------------------------------------------ */

export function memoryUsage() {
  const total = os.totalmem();
  const free = os.freemem();
  const used = total - free;
  const proc = process.memoryUsage();

  return {
    totalBytes: total,
    usedBytes: used,
    freeBytes: free,
    percent: Math.round((used / total) * 1000) / 10,
    processBytes: proc.rss,
    heapUsedBytes: proc.heapUsed,
  };
}

/* ------------------------------------------------------------------ */
/* Disk                                                                */
/* ------------------------------------------------------------------ */

export async function diskUsage() {
  try {
    const stat = await fs.statfs(process.cwd());
    const total = stat.blocks * stat.bsize;
    const free = stat.bfree * stat.bsize;
    const used = total - free;
    return {
      totalBytes: total,
      usedBytes: used,
      freeBytes: free,
      percent: total > 0 ? Math.round((used / total) * 1000) / 10 : 0,
      available: true,
    };
  } catch {
    return { totalBytes: 0, usedBytes: 0, freeBytes: 0, percent: 0, available: false };
  }
}

/** Space taken by the database file. */
export async function databaseSize() {
  const url = process.env.DATABASE_URL ?? "";
  const file = url.replace(/^file:/, "");
  const path = file.startsWith(".") ? `${process.cwd()}/prisma/${file.replace(/^\.\//, "")}` : file;

  let bytes = 0;
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      const st = await fs.stat(`${path}${suffix}`);
      bytes += st.size;
    } catch {
      // skip if missing
    }
  }
  return bytes;
}

/* ------------------------------------------------------------------ */
/* Network                                                             */
/* ------------------------------------------------------------------ */

export type NetworkInfo = {
  interfaceName: string;
  linkSpeedMbps: number | null;
  receivedBytes: number | null;
  sentBytes: number | null;
  addresses: string[];
  available: boolean;
  /** true while the first measurement is still in progress - the counters arrive shortly, it is not an error. */
  measuring?: boolean;
};

/**
 * Reading adapter counters starts PowerShell on Windows, so it takes ~2 seconds.
 * Since this value does not change meaningfully within seconds it is cached for a short time:
 * the first request measures, later ones return instantly from the cache and it is refreshed in the background.
 */
const NETWORK_TTL_MS = 20_000;

let networkCache: { value: NetworkInfo; at: number } | null = null;
let networkRefreshing = false;

/** Cached network info - the management panel uses this. */
export async function networkInfo(): Promise<NetworkInfo> {
  const now = Date.now();

  if (networkCache) {
    // If the cache has gone stale, refresh it in the background and give the requester the old value without waiting
    if (now - networkCache.at > NETWORK_TTL_MS && !networkRefreshing) {
      networkRefreshing = true;
      void readNetworkInfo()
        .then((value) => { networkCache = { value, at: Date.now() }; })
        .catch(() => undefined)
        .finally(() => { networkRefreshing = false; });
    }
    return networkCache.value;
  }

  // Cold cache: start the measurement in the background, do not make the page wait
  if (!networkRefreshing) {
    networkRefreshing = true;
    void readNetworkInfo()
      .then((value) => { networkCache = { value, at: Date.now() }; })
      .catch(() => undefined)
      .finally(() => { networkRefreshing = false; });
  }

  return { ...addressOnly(), measuring: true };
}

/** Information read instantly from the operating system, shown before the measurement arrives. */
function addressOnly(): NetworkInfo {
  const interfaces = os.networkInterfaces();
  const addresses = Object.values(interfaces)
    .flat()
    .filter((n): n is os.NetworkInterfaceInfo => Boolean(n) && !n!.internal && n!.family === "IPv4")
    .map((n) => n.address);

  return {
    interfaceName: Object.keys(interfaces)[0] ?? "-",
    linkSpeedMbps: null,
    receivedBytes: null,
    sentBytes: null,
    addresses,
    available: false,
  };
}

/**
 * Linux: the busiest real interface in /proc/net/dev. In Docker the host's own
 * counters are mounted at HOST_NET_DEV (/proc/1/net/dev of the host), otherwise
 * the container's interface is read.
 */
function readLinuxNetwork(addresses: string[]): NetworkInfo | null {
  try {
    const rows = readFileSync(process.env.HOST_NET_DEV || "/proc/net/dev", "utf8").split("\n").slice(2)
      .map((line) => line.split(":"))
      .filter((parts) => parts.length === 2)
      .map(([name, rest]) => {
        const f = rest.trim().split(/\s+/).map(Number);
        return { name: name.trim(), rx: f[0] || 0, tx: f[8] || 0 };
      })
      .filter((r) => r.name !== "lo" && !/^(docker|br-|veth)/.test(r.name))
      .sort((a, b) => b.rx + b.tx - (a.rx + a.tx));
    if (!rows[0]) return null;
    let speed: number | null = null;
    try { speed = Number(readFileSync(`/sys/class/net/${rows[0].name}/speed`, "utf8")) || null; } catch { /* not visible in a container */ }
    return { interfaceName: rows[0].name, linkSpeedMbps: speed && speed > 0 ? speed : null, receivedBytes: rows[0].rx, sentBytes: rows[0].tx, addresses, available: true };
  } catch {
    return null;
  }
}

/** Reads the real adapter counters (Windows: PowerShell, Linux: /proc/net/dev); elsewhere address info only. */
async function readNetworkInfo(): Promise<NetworkInfo> {
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((n): n is os.NetworkInterfaceInfo => Boolean(n) && !n!.internal && n!.family === "IPv4")
    .map((n) => n.address);

  if (process.platform === "linux") {
    const linux = readLinuxNetwork(addresses);
    if (linux) return linux;
  }
  if (process.platform !== "win32") {
    return {
      interfaceName: Object.keys(os.networkInterfaces())[0] ?? "-",
      linkSpeedMbps: null,
      receivedBytes: null,
      sentBytes: null,
      addresses,
      available: false,
    };
  }

  try {
    const script = `
      $a = Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | Select-Object -First 1
      if (-not $a) { '{}' ; exit }
      $s = Get-NetAdapterStatistics -Name $a.Name
      [pscustomobject]@{
        name = $a.Name
        speed = [int64]$a.LinkSpeed.Split(' ')[0]
        unit = $a.LinkSpeed.Split(' ')[1]
        rx = [int64]$s.ReceivedBytes
        tx = [int64]$s.SentBytes
      } | ConvertTo-Json -Compress
    `;
    const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      timeout: 4000,
      windowsHide: true,
    });

    const data = JSON.parse(stdout.trim() || "{}");
    if (!data.name) throw new Error("no adapter");

    const unit = String(data.unit ?? "Mbps").toLowerCase();
    const speed = Number(data.speed) || 0;
    const mbps = unit.startsWith("g") ? speed * 1000 : unit.startsWith("k") ? speed / 1000 : speed;

    return {
      interfaceName: String(data.name),
      linkSpeedMbps: mbps,
      receivedBytes: Number(data.rx) || 0,
      sentBytes: Number(data.tx) || 0,
      addresses,
      available: true,
    };
  } catch {
    return {
      interfaceName: "-",
      linkSpeedMbps: null,
      receivedBytes: null,
      sentBytes: null,
      addresses,
      available: false,
    };
  }
}

/* ------------------------------------------------------------------ */
/* Latency measures                                                    */
/* ------------------------------------------------------------------ */

/** Event loop latency - shows how busy the server is. */
export async function eventLoopLag() {
  const t0 = performance.now();
  await new Promise((r) => setImmediate(r));
  return Math.round((performance.now() - t0) * 100) / 100;
}

/** How long a simple database query takes. */
export async function databaseLatency() {
  const t0 = performance.now();
  await db.$queryRawUnsafe("SELECT 1");
  return Math.round((performance.now() - t0) * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* Bulk summary                                                        */
/* ------------------------------------------------------------------ */

export async function systemSnapshot() {
  const [cpu, disk, net, lag, dbMs, dbBytes] = await Promise.all([
    cpuUsage(),
    diskUsage(),
    networkInfo(),
    eventLoopLag(),
    databaseLatency(),
    databaseSize(),
  ]);

  return {
    cpu,
    memory: memoryUsage(),
    disk,
    network: net,
    latency: { eventLoopMs: lag, databaseMs: dbMs },
    database: { bytes: dbBytes },
    host: {
      platform: process.platform,
      release: os.release(),
      hostname: os.hostname(),
      nodeVersion: process.version,
      uptimeSeconds: Math.round(os.uptime()),
      processUptimeSeconds: Math.round(process.uptime()),
    },
    takenAt: new Date().toISOString(),
  };
}

export type SystemSnapshot = Awaited<ReturnType<typeof systemSnapshot>>;

/** Bytes -> readable unit */
export function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  return `${value.toFixed(value >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

/** Seconds -> "3d 4h 12m" */
export function formatUptime(seconds: number) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  parts.push(`${m}m`);
  return parts.join(" ");
}
