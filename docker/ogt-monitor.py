#!/usr/bin/env python3
"""OPS MONITOR for the Ubuntu VPS - the Linux counterpart of scripts/ops-monitor.mjs.

Run once a minute by ogt-monitor.timer (installed by docker/vps.sh). It:
  - appends new container log lines to /opt/oldgrowtopia/applogs/<game|site|system|vps>/<YYYY-MM-DD>.log
    (game = C++ server, site = site + discovery proxy, system = MariaDB, tunnel and host
    notes, vps = SSH and fail2ban); the founder's Logs page reads them (mounted as /app/logs);
  - writes the Security Center's ops_status rows (vps, resources, processes, monitor) and
    minute metrics (ops_metrics), in the shapes src/lib/ops-center.ts reads;
  - records security events: SSH failures per address and hour, SSH logins (new addresses are
    HIGH), fail2ban bans, container restarts or stops, high CPU/memory, low disk, and a VM
    restart without a clean shutdown;
  - deletes daily log files older than 30 days.
Opens no port; reaches MariaDB only through `docker exec` as root inside its container.
"""
import datetime as dt
import ipaddress
import json
import os
import re
import shutil
import subprocess
import time

PROJECT = "oldgrowtopia"
LOGS = "/opt/oldgrowtopia/applogs"
STATE = "/var/lib/ogt-monitor/state.json"
KEEP_DAYS = 30
SOURCES = {"server": "game", "site": "site", "proxy": "site", "mariadb": "system", "tunnel": "system"}

errors = []


def run(*args, stdin=None, timeout=60):
    return subprocess.run(args, input=stdin, capture_output=True, text=True, timeout=timeout).stdout


def step(name, fn, *args):
    try:
        return fn(*args)
    except Exception as e:  # one failing part must not stop the others
        errors.append(f"{name}: {e}"[:200])
        return None


def now():
    return int(time.time())


def day(ts=None):
    return dt.datetime.fromtimestamp(ts or time.time(), dt.timezone.utc).strftime("%Y-%m-%d")


def write_log(category, line, ts=None):
    os.makedirs(f"{LOGS}/{category}", mode=0o700, exist_ok=True)
    with open(f"{LOGS}/{category}/{day(ts)}.log", "a", encoding="utf-8", errors="replace") as f:
        f.write(line.rstrip("\n") + "\n")


def sql_str(value):
    return "'" + str(value).replace("\\", "\\\\").replace("'", "\\'").replace("\0", "") + "'"


def sql(statements):
    if not statements:
        return ""
    script = "\n".join(statements)
    return run("docker", "exec", "-i", f"{PROJECT}-mariadb-1", "sh", "-c",
               'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot -N "$MARIADB_DATABASE"', stdin=script)


def clean_ip(value):
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        return None


events = []


def event(key, kind, severity="MEDIUM", detail="", source="vps", critical=False, actor="", at=None, update=False, ip=None):
    suffix = f" [network ip={ip}]" if ip else ""
    detail = " ".join(str(detail).split())[: 768 - len(suffix)] + suffix
    events.append(
        "INSERT INTO security_events(event_key,source,kind,severity,critical,actor,detail,high_confidence,occurred_at) "
        f"VALUES({sql_str(key[:64])},{sql_str(source)},{sql_str(kind)},{sql_str(severity)},{1 if critical else 0},"
        f"{sql_str(actor[:64])},{sql_str(detail)},0,{at or now()}) "
        f"ON DUPLICATE KEY UPDATE detail=IF({1 if update else 0}, VALUES(detail), detail);")


metrics = {}


# ------------------------------------------------------------------ logs
def copy_container_logs(state):
    since = state.get("logs_since", now() - 60)
    until = now()
    for service, category in SOURCES.items():
        name = f"{PROJECT}-{service}-1"
        out = subprocess.run(["docker", "logs", "--timestamps", "--since", str(since), "--until", str(until), name],
                             capture_output=True, text=True, timeout=60, errors="replace")
        for line in (out.stdout + out.stderr).splitlines():
            stamp, _, text = line.partition(" ")
            ts = int(dt.datetime.fromisoformat(stamp[:19]).replace(tzinfo=dt.timezone.utc).timestamp()) if len(stamp) >= 19 else until
            prefix = "" if service in ("server", "site") else f"[{service}] "
            write_log(category, f"{stamp[:19]}Z {prefix}{text}", ts)
    state["logs_since"] = until


# ------------------------------------------------------------------ SSH and fail2ban
SSH_FAIL = re.compile(r"(?:Failed \S+|Invalid user \S*|authentication failure|Connection closed by authenticating user \S+) .*?from (\S+)")
SSH_OK = re.compile(r"Accepted (\S+) for (\S+) from (\S+)")


def watch_ssh(state):
    since = state.get("ssh_cursor")
    args = ["journalctl", "-u", "ssh", "-o", "json", "--no-pager"]
    args += ["--after-cursor", since] if since else ["--since", "-2min"]
    failures = {}
    known = set(state.get("ssh_known", []))
    for raw in run(*args).splitlines():
        try:
            entry = json.loads(raw)
        except ValueError:
            continue
        state["ssh_cursor"] = entry.get("__CURSOR", since)
        msg = str(entry.get("MESSAGE", ""))
        ts = int(int(entry.get("__REALTIME_TIMESTAMP", "0")) / 1_000_000) or now()
        write_log("vps", f"{dt.datetime.fromtimestamp(ts, dt.timezone.utc):%Y-%m-%dT%H:%M:%S}Z [sshd] {msg}", ts)
        if m := SSH_OK.search(msg):
            ip = clean_ip(m.group(3))
            new = ip not in known
            event(f"vps:ssh:{ts}:{ip}", "VPS_SSH_LOGIN_NEW_ADDRESS" if new else "VPS_SSH_LOGIN", "HIGH" if new else "INFO",
                  f"SSH login as {m.group(2)} with {m.group(1)}.", critical=True, actor=m.group(2), at=ts, ip=ip)
            if ip:
                known.add(ip)
        elif m := SSH_FAIL.search(msg):
            ip = clean_ip(m.group(1))
            if ip:
                failures[(ts // 3600, ip)] = failures.get((ts // 3600, ip), 0) + 1
    state["ssh_known"] = sorted(known)[-50:]
    hourly = state.setdefault("ssh_hourly", {})
    for (hour, ip), n in failures.items():
        key = f"{hour}:{ip}"
        hourly[key] = hourly.get(key, 0) + n
        event(f"vps:auth:{hour}:{ip}", "VPS_AUTH_FAILURES", "MEDIUM", f"{hourly[key]} failed SSH logins in this hour.",
              at=hour * 3600, update=True, ip=ip)
    state["ssh_hourly"] = {k: v for k, v in hourly.items() if int(k.split(":")[0]) >= now() // 3600 - 2}
    metrics["rdp_failed"] = sum(failures.values())  # the Security Center's remote-login attack chart


def watch_fail2ban(state):
    jails = re.findall(r"Jail list:\s*(.*)", run("fail2ban-client", "status"))
    seen_before = set(state.get("banned", []))
    pairs = set()
    for jail in (jails[0].replace(",", " ").split() if jails else []):
        listed = re.findall(r"Banned IP list:\s*(.*)", run("fail2ban-client", "status", jail))
        for ip in (listed[0].split() if listed else []):
            if not clean_ip(ip):
                continue
            pairs.add(f"{jail}:{ip}")
            if f"{jail}:{ip}" not in seen_before:
                event(f"vps:block:{jail}:{ip}:{day()}", "VPS_IP_BLOCKED", "INFO", f"Banned by fail2ban ({jail}).", ip=ip)
                write_log("vps", f"{dt.datetime.now(dt.timezone.utc):%Y-%m-%dT%H:%M:%S}Z [fail2ban] {jail} banned {ip}")
    state["banned"] = sorted(pairs)
    blocked = len({p.split(":", 1)[1] for p in pairs})
    metrics["rdp_blocked_total"] = blocked
    return blocked


# ------------------------------------------------------------------ host and containers
def watch_resources(state):
    prev = state.get("cpu")
    with open("/proc/stat") as f:
        fields = [int(x) for x in f.readline().split()[1:]]
    idle, total = fields[3] + fields[4], sum(fields)
    cpu = round(100 * (1 - (idle - prev[0]) / max(1, total - prev[1]))) if prev else 0
    state["cpu"] = [idle, total]
    mem = dict(line.split(":", 1) for line in open("/proc/meminfo"))
    kb = lambda k: int(mem[k].split()[0])
    mem_used = round(100 * (1 - kb("MemAvailable") / kb("MemTotal")))
    disk = shutil.disk_usage("/")
    free_gb, total_gb = round(disk.free / 1024**3, 1), round(disk.total / 1024**3, 1)
    uptime_h = round(float(open("/proc/uptime").read().split()[0]) / 3600, 1)
    metrics.update(cpu=cpu, mem=mem_used, disk_free_gb=free_gb)
    hour = now() // 3600
    high = state.setdefault("high_cpu_minutes", 0)
    state["high_cpu_minutes"] = high + 1 if cpu >= 90 else 0
    if state["high_cpu_minutes"] == 5:
        event(f"sys:cpu:{hour}", "SYSTEM_CPU_HIGH", "MEDIUM", f"CPU has been at {cpu}% or more for 5 minutes. Players may notice lag.", source="system")
    if mem_used >= 90:
        event(f"sys:mem:{hour}", "SYSTEM_MEMORY_HIGH", "MEDIUM", f"Memory is {mem_used}% used.", source="system")
    if free_gb < 5:
        event(f"sys:disk:{day()}", "SYSTEM_DISK_LOW", "HIGH", f"Only {free_gb} GB free on /. Saves and backups fail when it fills up.", source="system", critical=True)
    return {"cpu": cpu, "memUsed": mem_used, "memTotalGb": round(kb("MemTotal") / 1024**2, 1),
            "diskFreeGb": free_gb, "diskTotalGb": total_gb, "uptimeHours": uptime_h}


def watch_containers(state):
    stats = {}
    for line in run("docker", "stats", "--no-stream", "--format", "{{json .}}").splitlines():
        s = json.loads(line)
        mem = s.get("MemUsage", "0MiB").split("/")[0].strip()
        num = float(re.sub(r"[^0-9.]", "", mem) or 0)
        stats[s["Name"]] = (float(s.get("CPUPerc", "0%").rstrip("%") or 0), num / 1024 if "KiB" in mem else num * 1024 if "GiB" in mem else num)
    processes = []
    restarts_before = state.get("restarts", {})
    status_before = state.get("status", {})
    restarts_now, status_now = {}, {}
    for line in run("docker", "ps", "-a", "--filter", f"label=com.docker.compose.project={PROJECT}",
                    "--format", "{{.Names}}\t{{.State}}").splitlines():
        name, status = line.split("\t")
        restarts = int(run("docker", "inspect", "--format", "{{.RestartCount}}", name).strip() or 0)
        restarts_now[name], status_now[name] = restarts, status
        service = name.removeprefix(f"{PROJECT}-").removesuffix("-1")
        cpu, mem = stats.get(name, (0.0, 0.0))
        processes.append({"name": service, "status": "online" if status == "running" else status,
                          "restarts": restarts, "cpu": round(cpu), "memoryMb": round(mem)})
        before = restarts_before.get(name)
        if before is not None and restarts > before:
            event(f"sys:restart:{service}:{restarts}", "SYSTEM_PROCESS_RESTART", "HIGH" if restarts - before >= 3 else "MEDIUM",
                  f"{service} restarted {restarts - before} time(s).", source="system")
        if status != "running" and status_before.get(name) == "running":
            event(f"sys:down:{service}:{now()}", "SYSTEM_PROCESS_DOWN", "HIGH", f"{service} is {status}.", source="system", critical=True)
    state["restarts"], state["status"] = restarts_now, status_now
    return processes


def watch_boot(state):
    boot = open("/proc/sys/kernel/random/boot_id").read().strip()
    if state.get("boot") == boot:
        return
    if state.get("boot"):
        previous = run("journalctl", "-b", "-1", "--no-pager", "-o", "cat", "-n", "200")
        clean = "systemd-shutdown" in previous or "Reached target System Shutdown" in previous or "Reached target reboot" in previous.lower()
        if clean:
            event(f"sys:boot:{boot}", "SYSTEM_RESTART", "INFO", "The VPS restarted after a clean shutdown.", source="system", critical=True)
        else:
            event(f"sys:boot:{boot}", "SYSTEM_UNEXPECTED_SHUTDOWN", "HIGH",
                  "The VPS restarted without a clean shutdown (power cut or a reset by the provider).", source="system", critical=True)
        write_log("system", f"{dt.datetime.now(dt.timezone.utc):%Y-%m-%dT%H:%M:%S}Z [host] booted ({'clean' if clean else 'unclean'} previous shutdown)")
    state["boot"] = boot


def prune_logs():
    cutoff = day(time.time() - KEEP_DAYS * 86400)
    for category in os.listdir(LOGS) if os.path.isdir(LOGS) else []:
        for name in os.listdir(f"{LOGS}/{category}"):
            if name.endswith(".log") and name[:10] < cutoff:
                os.remove(f"{LOGS}/{category}/{name}")


def main():
    os.makedirs(os.path.dirname(STATE), mode=0o700, exist_ok=True)
    try:
        state = json.load(open(STATE))
    except (OSError, ValueError):
        state = {}
    step("logs", copy_container_logs, state)
    step("ssh", watch_ssh, state)
    blocked = step("fail2ban", watch_fail2ban, state) or 0
    resources = step("resources", watch_resources, state)
    processes = step("containers", watch_containers, state) or []
    step("boot", watch_boot, state)
    if dt.datetime.now(dt.timezone.utc).minute == 7:
        step("prune", prune_logs)

    ufw_on = "Status: active" in run("ufw", "status")
    limits_on = "OGT-LIMITS" in run("iptables", "-S", "DOCKER-USER")
    f2b_on = run("systemctl", "is-active", "fail2ban").strip() == "active"
    vps = {"protection": {"firewall": [{"name": "UFW", "on": ufw_on}, {"name": "Docker port limits", "on": limits_on}],
                          "guard": {"installed": f2b_on, "state": f"{blocked} banned" if f2b_on else "stopped"}},
           "blockedAddresses": blocked, "knownAddresses": state.get("ssh_known", [])}
    at = now() // 60 * 60
    statements = [
        "CREATE TABLE IF NOT EXISTS ops_metrics (at BIGINT NOT NULL, kind VARCHAR(40) NOT NULL, value DOUBLE NOT NULL, PRIMARY KEY (at, kind), INDEX(kind, at));",
        "CREATE TABLE IF NOT EXISTS ops_status (name VARCHAR(32) NOT NULL PRIMARY KEY, value MEDIUMTEXT NOT NULL, updated_at BIGINT NOT NULL);",
        *events,
        *(f"INSERT INTO ops_metrics(at,kind,value) VALUES({at},{sql_str(k)},{float(v)}) ON DUPLICATE KEY UPDATE value=VALUES(value);"
          for k, v in metrics.items()),
    ]
    for name, value in (("vps", vps), ("resources", resources), ("processes", processes),
                        ("monitor", {"at": now(), "errors": errors, "logDays": KEEP_DAYS, "pid": os.getpid()})):
        if value is not None:
            statements.append(f"INSERT INTO ops_status(name,value,updated_at) VALUES({sql_str(name)},{sql_str(json.dumps(value))},{now()}) "
                              "ON DUPLICATE KEY UPDATE value=VALUES(value),updated_at=VALUES(updated_at);")
    if dt.datetime.now(dt.timezone.utc).minute == 7:
        statements.append(f"DELETE FROM ops_metrics WHERE at < {now() - 30 * 86400};")
    sql(statements)
    with open(STATE + ".tmp", "w") as f:
        json.dump(state, f)
    os.replace(STATE + ".tmp", STATE)


if __name__ == "__main__":
    main()
