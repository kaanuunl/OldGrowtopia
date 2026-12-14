#!/bin/bash
# Live stack control on the Ubuntu VPS; installed as /usr/local/bin/ogt.
#
#   ogt prepare ID        build releases/ID and run the whole test suite on it
#                         in the isolated test stack; the live stack is untouched
#   ogt switch ID         back up, make releases/ID live, health-check; on failure
#                         the previous release is restored
#   ogt release ID        prepare + switch (what docker/deploy-vps.sh runs)
#   ogt rollback          make the previous release live again
#   ogt backup [auto]     game + site databases into /opt/oldgrowtopia/backups/auto
#                         (systemd timer: daily 04:00 Turkey time; auto sets kept 14 days)
#   ogt requests          run the founder panel's signed backup/rollback requests
#   ogt monitor           one pass of the ops monitor (timer: every minute)
#   ogt restore-game F..  import game.sql.gz [ops.sql.gz] (game server stopped meanwhile)
#   ogt restore-site F    replace the site database with a site.db[.gz]
#   ogt db-grants         reapply the application account's least privileges
#   ogt geoip-update      refresh the GeoIP data in shared/geo (timer: monthly)
#   ogt health            check the live stack
#   ogt <compose args>    e.g. `ogt ps`, `ogt logs --tail 50 site`
set -euo pipefail
base=/opt/oldgrowtopia
umask 077

die() { printf 'ogt: %s\n' "$*" >&2; exit 1; }
compose_for() {
  local dir=$1; shift
  RELEASE=$(basename "$dir") docker compose -p oldgrowtopia -f "$dir/docker/compose.prod.yml" "$@"
}
current() { readlink -e "$base/current" 2>/dev/null || true; }
live() {
  local dir; dir=$(current)
  [ -n "$dir" ] || die "no live release yet"
  compose_for "$dir" "$@"
}
running() { [ -n "$(current)" ] && [ -n "$(live ps --status running -q "$1" 2>/dev/null)" ]; }

health() {
  local dir=${1:-$(current)} body
  compose_for "$dir" exec -T site node -e "fetch('http://127.0.0.1:3000/api/ping').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" || { echo "site: /api/ping failed"; return 1; }
  body=$(curl -fsS -m 10 http://127.0.0.1/growtopia/server_data.php) || { echo "proxy: HTTP server_data.php failed"; return 1; }
  case $body in *"server|"*) ;; *) echo "proxy: unexpected server_data.php body"; return 1 ;; esac
  curl -fsSk -m 10 -o /dev/null https://127.0.0.1/growtopia/server_data.php || { echo "proxy: HTTPS server_data.php failed"; return 1; }
  [ -n "$(compose_for "$dir" ps --status running -q server)" ] || { echo "server: not running"; return 1; }
  echo "health: site, proxy (80/443) and game server OK"
}

# Sets in backups/auto/<time>-<kind>/ with a manifest (docker/ogt-backup.py), as the panel reads them.
backup() {
  running mariadb || die "MariaDB is not running; nothing to back up"
  python3 "$(current)/docker/ogt-backup.py" backup "${1:-manual}" "${2:-ogt}"
}

# Accepts our backups and the Windows ones (game.sql.gz without USE, then ops.sql.gz).
restore_game() {
  local file
  for file in "$@"; do
    [ -f "$file" ] && gzip -t "$file" || die "need readable .sql.gz files: $file"
  done
  running mariadb || die "MariaDB is not running"
  if running server; then live stop server; fi
  for file in "$@"; do
    gunzip -c "$file" | live exec -T mariadb sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot "$MARIADB_DATABASE"'
    echo "restore-game: imported $file"
  done
  live start server
}

restore_site() {
  local file=$1 dir tmp
  [ -f "$file" ] || die "need a site.db or site.db.gz"
  dir=$(docker volume inspect oldgrowtopia_sitedata --format '{{.Mountpoint}}')
  tmp=$(mktemp "$dir/site.db.restore.XXXXXX")
  case $file in *.gz) gunzip -c "$file" > "$tmp" ;; *) cp "$file" "$tmp" ;; esac
  [ "$(sqlite3 "$tmp" 'PRAGMA integrity_check;')" = ok ] || { rm -f "$tmp"; die "$file fails integrity_check"; }
  live stop site proxy tunnel
  rm -f "$dir/site.db-wal" "$dir/site.db-shm"
  mv -f "$tmp" "$dir/site.db"
  live up -d --wait site proxy tunnel
  echo "restore-site: $file is live"
}

# Least-privilege grants (docker/mariadb-app-grants.sh); apps connecting afterwards get them.
# Piped in, so it also works on a MariaDB container started by an older release.
db_grants() {
  local script=${1:-$(current)/docker/mariadb-app-grants.sh}
  running mariadb || die "MariaDB is not running"
  live exec -T mariadb sh -s < "$script"
  echo "db-grants: application account limited to data access and migrations"
}

# DB-IP Lite through scripts/geoip-update.mjs; it swaps current.json only after a verified build.
geoip_update() {
  install -d -m 700 "$base/shared/geo"
  live run --rm --no-deps --entrypoint node -e GEO_DIR=/geo-rw -v "$base/shared/geo:/geo-rw" site scripts/geoip-update.mjs
}

#
# The Discord bot's speech-to-text image (docker/whisper.Dockerfile): built only when its tag is
# missing - compiling whisper.cpp takes minutes of CPU, so it runs at the lowest priority next
# to the live game. A CPU the native build can't handle gets the portable one.
whisper_image() {
  local dir=$1 image=${WHISPER_IMAGE:-oldgrowtopia-whisper:v1.8.2-base-q5_1}
  docker image inspect "$image" >/dev/null 2>&1 && return 0
  echo "== build $image (once)"
  nice -n 19 docker build -q -t "$image" -f "$dir/docker/whisper.Dockerfile" "$dir/docker" \
    || nice -n 19 docker build -q --build-arg GGML_NATIVE=OFF -t "$image" -f "$dir/docker/whisper.Dockerfile" "$dir/docker" \
    || die "the speech-to-text image ($image) did not build; the live stack is untouched"
}

prepare() {
  local id=$1 dir=$base/releases/$1
  [ -d "$dir" ] || die "no such release: $dir"
  whisper_image "$dir"
  echo "== build $id"
  compose_for "$dir" build
  if [ "${SKIP_TESTS:-0}" = 1 ]; then
    echo "== tests skipped (SKIP_TESTS=1)"
    return
  fi
  echo "== test suite in the isolated test stack"
  local rc=0
  (cd "$dir" && sh docker/mac-local.sh up && sh docker/mac-local.sh test) || rc=$?
  (cd "$dir" && sh docker/mac-local.sh clean) >/dev/null 2>&1 || true
  [ "$rc" -eq 0 ] || die "tests failed on the VPS; the live stack is untouched"
}

point_current() { ln -sfn "$1" "$base/current.new" && mv -Tf "$base/current.new" "$base/current"; }

switch() {
  local id=$1 dir=$base/releases/$1 prev
  [ -d "$dir" ] || die "no such release: $dir"
  install -d -m 700 "$base/backups/auto" "$base/backups/requests" "$base/backups/results" "$base/applogs"
  for f in prod.env mariadb.env cloudflare-tunnel.env certs/ca.crt certs/leaf.crt certs/leaf.key; do
    [ -e "$base/shared/$f" ] || die "missing $base/shared/$f"
  done
  prev=$(current)
  if running mariadb; then
    # The new release's tool: the live one may predate it.
    echo "== backup before switching"; python3 "$dir/docker/ogt-backup.py" backup manual "release $id"
    # Before the app reconnects: database-level grants bind at connection time.
    db_grants "$dir/docker/mariadb-app-grants.sh"
  fi
  echo "== switch to $id"
  point_current "$dir"
  if compose_for "$dir" up -d --wait --wait-timeout 300 --remove-orphans && health "$dir"; then
    [ -n "$prev" ] && [ "$prev" != "$dir" ] && ln -sfn "$prev" "$base/previous"
    install_tools
    prune
    echo "== live: $id"
    return
  fi
  if [ -n "$prev" ] && [ "$prev" != "$dir" ]; then
    echo "== health check failed; rolling back to $(basename "$prev")"
    point_current "$prev"
    compose_for "$prev" up -d --wait --wait-timeout 300 --remove-orphans
    health "$prev" || true
    die "release $id failed and was rolled back"
  fi
  die "release $id failed its health check (no previous release to restore)"
}

rollback() {
  local prev cur
  prev=$(readlink -e "$base/previous" 2>/dev/null || true)
  cur=$(current)
  [ -n "$prev" ] && [ -d "$prev" ] || die "no previous release"
  point_current "$prev"
  compose_for "$prev" up -d --wait --wait-timeout 300 --remove-orphans
  ln -sfn "$cur" "$base/previous"
  health "$prev"
  echo "== live: $(basename "$prev") (rolled back)"
}

install_tools() {
  ln -sfn "$base/current/docker/vps.sh" /usr/local/bin/ogt
  chmod 700 "$base/current/docker/vps.sh"
  cat > /etc/systemd/system/ogt-backup.service <<EOF
[Unit]
Description=OldGrowtopia database backup
[Service]
Type=oneshot
ExecStart=/usr/local/bin/ogt backup auto schedule
EOF
  cat > /etc/systemd/system/ogt-backup.timer <<EOF
[Unit]
Description=OldGrowtopia database backup, daily at 04:00 Turkey time
[Timer]
OnCalendar=*-*-* 01:00:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
EOF
  cat > /etc/systemd/system/ogt-geoip.service <<EOF
[Unit]
Description=OldGrowtopia GeoIP refresh
[Service]
Type=oneshot
ExecStart=/usr/local/bin/ogt geoip-update
EOF
  cat > /etc/systemd/system/ogt-geoip.timer <<EOF
[Unit]
Description=OldGrowtopia GeoIP refresh, monthly
[Timer]
OnCalendar=*-*-03 04:30:00
Persistent=true
[Install]
WantedBy=timers.target
EOF
  cat > /etc/systemd/system/ogt-monitor.service <<EOF
[Unit]
Description=OldGrowtopia ops monitor (logs, resources, security events)
[Service]
Type=oneshot
ExecStart=/usr/local/bin/ogt monitor
EOF
  cat > /etc/systemd/system/ogt-monitor.timer <<EOF
[Unit]
Description=OldGrowtopia ops monitor, every minute
[Timer]
OnCalendar=minutely
AccuracySec=5s
[Install]
WantedBy=timers.target
EOF
  # The panel's backup and rollback requests run as soon as the site writes them.
  cat > /etc/systemd/system/ogt-requests.service <<EOF
[Unit]
Description=OldGrowtopia backup and rollback requests from the founder panel
[Service]
Type=oneshot
ExecStart=/usr/local/bin/ogt requests
EOF
  cat > /etc/systemd/system/ogt-requests.path <<EOF
[Unit]
Description=Watch for OldGrowtopia backup requests
[Path]
PathExistsGlob=$base/backups/requests/*.json
[Install]
WantedBy=paths.target
EOF
  systemctl daemon-reload
  systemctl enable --now ogt-backup.timer ogt-geoip.timer ogt-monitor.timer ogt-requests.path >/dev/null 2>&1
}

# Keep the live, previous and three newest releases with their images.
prune() {
  local keep dir id
  keep="$(current) $(readlink -e "$base/previous" 2>/dev/null || true) $(ls -1d "$base"/releases/*/ 2>/dev/null | sed 's#/$##' | sort | tail -3 | tr '\n' ' ')"
  for dir in "$base"/releases/*; do
    [ -d "$dir" ] || continue
    case " $keep " in *" $dir "*) continue ;; esac
    id=$(basename "$dir")
    docker image rm -f "oldgrowtopia-site:$id" "oldgrowtopia-server:$id" >/dev/null 2>&1 || true
    rm -rf "$dir"
  done
  docker image prune -f >/dev/null 2>&1 || true
  # Every release leaves build cache behind (35 GB after two weeks on a 59 GB disk, 2026-11-11):
  # a full disk stops MariaDB. Layers unused for two days go; the next build keeps the recent ones.
  docker builder prune -af --filter until=48h >/dev/null 2>&1 || true
  # The isolated test stack's own images and volumes of the last prepare (never the live stack's).
  docker image rm -f oldgrowtopia-mac-site oldgrowtopia-mac-server >/dev/null 2>&1 || true
  docker volume ls -q --filter label=com.docker.compose.project=oldgrowtopia-mac | xargs -r docker volume rm >/dev/null 2>&1 || true
}

case "${1:-}" in
  prepare) prepare "${2:?release id}" ;;
  switch) switch "${2:?release id}" ;;
  release) prepare "${2:?release id}"; switch "$2" ;;
  rollback) rollback ;;
  backup) backup "${2:-manual}" "${3:-ogt}" ;;
  requests) python3 "$(current)/docker/ogt-backup.py" requests ;;
  monitor) python3 "$(current)/docker/ogt-monitor.py" ;;
  restore-game) shift; [ $# -gt 0 ] || die "restore-game needs .sql.gz files"; restore_game "$@" ;;
  restore-site) restore_site "${2:?site.db}" ;;
  health) health ;;
  db-grants) db_grants ;;
  geoip-update) geoip_update ;;
  "") sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) live "$@" ;;
esac
