#!/usr/bin/env python3
"""BACKUPS on the Ubuntu VPS - the Linux counterpart of scripts/ops-backup.mjs (called by `ogt`).

  ogt-backup.py backup <auto|manual|pre-restore> [actor]   one backup set
  ogt-backup.py requests                                   the founder panel's signed requests

A set is backups/auto/<YYYY-MM-DDTHH-MM-SSZ>-<kind>/ in the layout src/lib/backups.ts reads:
  game.sql.gz   the game database (mariadb-dump --single-transaction --hex-blob) without the
                audit tables, which go to ops.sql.gz and are never restored, so a rollback
                cannot erase the audit trail
  site.db.gz    the site database through SQLite's online backup API, integrity-checked
  manifest.json kind, time, sizes and SHA-256 of every file
backups/state.json is the panel's status; requests/<id>.json are written (signed with
AUTH_SECRET) by the site, results/<id>.json report back. Code rollbacks are `ogt rollback`.
"""
import datetime as dt
import gzip
import hashlib
import hmac
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

BASE = "/opt/oldgrowtopia"
BACKUPS = f"{BASE}/backups"
SETS, REQUESTS, RESULTS = f"{BACKUPS}/auto", f"{BACKUPS}/requests", f"{BACKUPS}/results"
STATE = f"{BACKUPS}/state.json"
AUDIT_TABLES = ["security_events", "ops_metrics", "ops_status"]
REQUEST_MAX_AGE_MS = 10 * 60_000
KEEP_DAYS = {"auto": 14, "manual": 30, "pre-restore": 30}
MARIADB = "oldgrowtopia-mariadb-1"


def now_iso():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def read_json(path, default=None):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, value):
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    with open(path + ".tmp", "w") as f:
        json.dump(value, f)
    os.chmod(path + ".tmp", 0o600)
    os.replace(path + ".tmp", path)


def save_state(**patch):
    write_json(STATE, {**read_json(STATE, {}), **patch, "updatedAt": int(time.time() * 1000)})


def next_auto_ms():
    t = dt.datetime.now(dt.timezone.utc)
    nxt = t.replace(hour=1, minute=0, second=0, microsecond=0)
    if nxt <= t:
        nxt += dt.timedelta(days=1)
    return int(nxt.timestamp() * 1000)


def mariadb(args, data=None, out=None):
    """Runs a MariaDB client tool as root inside its container; `out` streams stdout to a file."""
    cmd = ["docker", "exec", "-i", MARIADB, "sh", "-c", 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec ' + args]
    return subprocess.run(cmd, input=data, stdout=out or subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=1800)


def sql_str(value):
    return "'" + str(value).replace("\\", "\\\\").replace("'", "\\'") + "'"


def event(kind, severity, detail, actor=""):
    """A Security Center event; a database problem never stops a backup."""
    try:
        key = f"sys:backup:{kind}:{int(time.time() * 1000)}"
        mariadb('mariadb -uroot "$MARIADB_DATABASE"', data=(
            "INSERT INTO security_events(event_key,source,kind,severity,critical,actor,detail,high_confidence,occurred_at) "
            f"VALUES({sql_str(key)},'system',{sql_str(kind)},{sql_str(severity)},1,{sql_str(actor[:64])},{sql_str(detail[:768])},0,{int(time.time())});").encode())
    except Exception:
        pass


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def site_db_path():
    mount = subprocess.run(["docker", "volume", "inspect", "oldgrowtopia_sitedata", "--format", "{{.Mountpoint}}"],
                           capture_output=True, text=True, check=True).stdout.strip()
    return f"{mount}/site.db"


def gzip_file(src, dst):
    with open(src, "rb") as fin, gzip.open(dst, "wb", compresslevel=6) as fout:
        shutil.copyfileobj(fin, fout, 1 << 20)


def take_backup(kind, actor="schedule"):
    started = time.time()
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
    set_id = f"{stamp}-{kind}"
    out = f"{SETS}/{set_id}"
    tmp = f"{SETS}/.{set_id}.tmp"
    os.makedirs(tmp, mode=0o700)
    save_state(running=set_id)
    try:
        dump = '--single-transaction --quick --hex-blob --skip-lock-tables --no-tablespaces'
        ignore = " ".join(f'--ignore-table="$MARIADB_DATABASE".{t}' for t in AUDIT_TABLES)
        for name, tables in (("game.sql.gz", f'{ignore} "$MARIADB_DATABASE"'), ("ops.sql.gz", f'"$MARIADB_DATABASE" {" ".join(AUDIT_TABLES)}')):
            with open(f"{tmp}/{name[:-3]}", "wb") as raw:
                mariadb(f"mariadb-dump -uroot {dump} {tables}", out=raw)
            gzip_file(f"{tmp}/{name[:-3]}", f"{tmp}/{name}")
            os.remove(f"{tmp}/{name[:-3]}")
        site_users = None
        if os.path.exists(site_db_path()):
            copy = f"{tmp}/site.db"
            subprocess.run(["sqlite3", site_db_path(), f".backup '{copy}'"], check=True, capture_output=True)
            check = subprocess.run(["sqlite3", copy, "PRAGMA integrity_check;"], capture_output=True, text=True).stdout.strip()
            if check != "ok":
                raise RuntimeError(f"site database copy is damaged: {check[:120]}")
            users = subprocess.run(["sqlite3", copy, 'SELECT COUNT(*) FROM "User";'], capture_output=True, text=True).stdout.strip()
            site_users = int(users) if users.isdigit() else None
            gzip_file(copy, f"{tmp}/site.db.gz")
            os.remove(copy)
        files = {name: {"size": os.path.getsize(f"{tmp}/{name}"), "sha256": sha256(f"{tmp}/{name}")}
                 for name in sorted(os.listdir(tmp))}
        manifest = {"version": 1, "id": set_id, "kind": kind, "actor": actor, "createdAt": now_iso(),
                    "durationMs": int((time.time() - started) * 1000), "database": "oldgrowtopia",
                    "siteUsers": site_users, "files": files, "gameBuild": None, "siteBuild": None,
                    "host": os.uname().nodename}
        write_json(f"{tmp}/manifest.json", manifest)
        for name in os.listdir(tmp):
            os.chmod(f"{tmp}/{name}", 0o600)
        os.replace(tmp, out)
        patch = {"lastOk": int(time.time() * 1000), "lastId": set_id, "lastError": "", "running": "", "nextAuto": next_auto_ms()}
        if kind == "auto":
            patch["lastAuto"] = int(started * 1000)
        save_state(**patch)
        prune()
        print(f"backup: {out}")
        return manifest
    except Exception as e:
        shutil.rmtree(tmp, ignore_errors=True)
        save_state(lastError=f"{now_iso()} {e}", running="", nextAuto=next_auto_ms())
        event("SYSTEM_BACKUP_FAILED", "HIGH", f"{kind} backup failed: {e}", actor)
        raise


def prune():
    now = time.time()
    for name in os.listdir(SETS):
        kind = name.split("Z-", 1)[-1]
        path = f"{SETS}/{name}"
        if name.startswith(".") or kind not in KEEP_DAYS:
            continue
        if now - os.path.getmtime(path) > KEEP_DAYS[kind] * 86400:
            shutil.rmtree(path, ignore_errors=True)


# ------------------------------------------------------------------ requests
def request_text(r):
    return "|".join(["ogt-backup-request-v1", str(r.get("id", "")), str(r.get("action", "")), str(r.get("backup", "")),
                     ",".join(map(str, r.get("parts", []))), str(r.get("by", "")), str(r.get("at", ""))])


def auth_secret():
    for line in open(f"{BASE}/shared/prod.env"):
        if line.startswith("AUTH_SECRET="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


def result(req_id, status=None, step=None, **patch):
    path = f"{RESULTS}/{req_id}.json"
    current = read_json(path, {"id": req_id, "steps": []})
    if status:
        current["status"] = status
    current.update(patch)
    if step:
        current["steps"] = current.get("steps", []) + [{"at": now_iso(), "text": step}]
    current["updatedAt"] = now_iso()
    write_json(path, current)


def compose(*args):
    current = os.path.realpath(f"{BASE}/current")
    env = {**os.environ, "RELEASE": os.path.basename(current)}
    subprocess.run(["docker", "compose", "-p", "oldgrowtopia", "-f", f"{current}/docker/compose.prod.yml", *args],
                   env=env, check=True, capture_output=True)


def import_game(path):
    with gzip.open(path, "rb") as f:
        mariadb('mariadb -uroot "$MARIADB_DATABASE"', data=f.read())


def restore(r):
    set_id = str(r.get("backup", ""))
    parts = [p for p in r.get("parts", []) if p in ("game", "site", "gamebuild", "sitebuild")]
    m = read_json(f"{SETS}/{set_id}/manifest.json")
    if not m or m.get("id") != set_id or not parts:
        return result(r["id"], "refused", "unknown backup or no parts")
    if any(p in ("gamebuild", "sitebuild") for p in parts):
        return result(r["id"], "refused", "code versions are rolled back with `ogt rollback` on Linux")
    for name in (["game.sql.gz"] if "game" in parts else []) + (["site.db.gz"] if "site" in parts else []):
        f = m["files"].get(name)
        p = f"{SETS}/{set_id}/{name}"
        if not f or not os.path.exists(p) or os.path.getsize(p) != f["size"] or sha256(p) != f["sha256"]:
            return result(r["id"], "failed", f"backup file {name} is damaged")
    result(r["id"], "running", f"restore of {', '.join(parts)} from {set_id} started", action="restore", by=r.get("by", ""), backup=set_id, parts=parts)
    safety = take_backup("pre-restore", str(r.get("by", "")))
    result(r["id"], step=f"pre-restore backup {safety['id']} taken", safety=safety["id"])
    try:
        if "game" in parts:
            compose("stop", "server")
            try:
                import_game(f"{SETS}/{set_id}/game.sql.gz")
                result(r["id"], step="game database restored")
            except Exception as e:
                result(r["id"], step=f"game database import failed ({e}); putting the pre-restore copy back")
                import_game(f"{SETS}/{safety['id']}/game.sql.gz")
                raise
        if "site" in parts:
            compose("stop", "site", "proxy", "tunnel")
            target = site_db_path()
            fd, tmp = tempfile.mkstemp(dir=os.path.dirname(target), prefix="site.db.restore.")
            os.close(fd)
            with gzip.open(f"{SETS}/{set_id}/site.db.gz", "rb") as fin, open(tmp, "wb") as fout:
                shutil.copyfileobj(fin, fout, 1 << 20)
            for suffix in ("-wal", "-shm"):
                if os.path.exists(target + suffix):
                    os.remove(target + suffix)
            os.replace(tmp, target)
            result(r["id"], step="site database restored")
    finally:
        compose("up", "-d", "--wait", "server", "site", "proxy", "tunnel")
    result(r["id"], "done", "rollback finished")
    event("SYSTEM_RESTORE_DONE", "HIGH", f"rolled back {', '.join(parts)} to {set_id}; previous state kept as {safety['id']}", str(r.get("by", "")))


def handle_requests():
    os.makedirs(REQUESTS, mode=0o700, exist_ok=True)
    secret = auth_secret().encode()
    for name in sorted(os.listdir(REQUESTS)):
        if not name.endswith(".json"):
            continue
        path = f"{REQUESTS}/{name}"
        r = read_json(path, {})
        os.remove(path)
        req_id = str(r.get("id", name[:-5]))[:40]
        if not req_id.replace("-", "").isalnum():
            continue
        now_ms = int(time.time() * 1000)
        at = r.get("at")
        fresh = isinstance(at, int) and now_ms - at < REQUEST_MAX_AGE_MS and at < now_ms + 60_000
        expected = hmac.new(secret, request_text(r).encode(), hashlib.sha256).hexdigest()
        signed = len(secret) >= 32 and hmac.compare_digest(expected, str(r.get("sig", "")))
        if not fresh or not signed:
            reason = "too old" if not fresh else "bad signature"
            result(req_id, "refused", f"request {reason}")
            event("SYSTEM_RESTORE_REFUSED", "HIGH", f"backup request {req_id} refused ({reason})", str(r.get("by", "")))
            continue
        try:
            if r.get("action") == "backup":
                result(req_id, "running", "backup started", action="backup", by=r.get("by", ""))
                m = take_backup("manual", str(r.get("by", "")))
                result(req_id, "done", f"backup {m['id']} ready", backup=m["id"])
            elif r.get("action") == "restore":
                restore(r)
            else:
                result(req_id, "refused", "unknown action")
        except Exception as e:
            result(req_id, "failed", f"failed: {e}"[:300])


if __name__ == "__main__":
    os.umask(0o077)
    os.makedirs(SETS, mode=0o700, exist_ok=True)
    if len(sys.argv) >= 3 and sys.argv[1] == "backup" and sys.argv[2] in KEEP_DAYS:
        take_backup(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "schedule")
    elif len(sys.argv) == 2 and sys.argv[1] == "requests":
        handle_requests()
    else:
        sys.exit(__doc__)
