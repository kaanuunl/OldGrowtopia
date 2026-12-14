#!/bin/sh
# Publishes the Mac-tested source to the Ubuntu VPS (server side: docker/vps.sh).
#
#   sh docker/deploy-vps.sh                 upload, build + test on the VPS, back up, go live
#   PREPARE_ONLY=1 sh docker/deploy-vps.sh  upload, build + test on the VPS; live stack untouched
#   SWITCH_ONLY=<id> sh docker/deploy-vps.sh back up and make an already prepared release live
#
# Refuses source that has not passed `sh docker/mac-local.sh test` (or changed since).
# The upload is the audited Docker context plus the Compose/ops files below: never
# .env files, databases, certificates or keys. The release runs as a systemd unit on
# the VPS, so a dropped SSH connection does not interrupt it; this script follows its log.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
host=${DEPLOY_HOST:-oldgrowtopia-vps}
base=/opt/oldgrowtopia
mkdir -p .local
stage=$(mktemp -d "$PWD/.local/release.XXXXXX")
trap 'rm -rf "$stage"' EXIT
# A signal ends the script (the EXIT trap cleans up); cleaning up and carrying on left the log follower looping forever
trap 'exit 130' HUP INT TERM

tested=$(cat .local/tested.sha256 2>/dev/null || true)
if [ -n "${SWITCH_ONLY:-}" ]; then
  # The release id ends with the first 8 characters of its source fingerprint.
  id=$SWITCH_ONLY command=switch
  if [ -z "$tested" ] || [ "${id##*-}" != "$(printf '%.8s' "$tested")" ]; then
    printf 'Release %s is not the source that passed `sh docker/mac-local.sh test`. Not switching.\n' "$id" >&2
    exit 1
  fi
else
  command=release
  [ "${PREPARE_ONLY:-}" = 1 ] && command=prepare
  sh docker/audit-mac-context.sh "$stage/src"
  hash=$(cat .local/context.sha256)
  # A prepare run only tests on the VPS; going live needs the Mac-tested source.
  if [ "$command" = release ] && [ "$hash" != "$tested" ]; then
    printf 'This source has not passed `sh docker/mac-local.sh up && sh docker/mac-local.sh test` (or changed since). Not deploying.\n' >&2
    exit 1
  fi
  for f in .dockerignore docker/compose.prod.yml docker/vps.sh docker/mariadb-app-grants.sh docker/ogt-backup.py docker/ogt-monitor.py docker/compose.mac.yml docker/mac-local.sh docker/mac-gateway.mjs docker/audit-mac-context.sh docker/tunnel-gw.mjs; do
    mkdir -p "$stage/src/$(dirname "$f")"
    cp "$f" "$stage/src/$f"
  done
  id=$(date -u +%Y%m%d-%H%M%S)-$(printf '%.8s' "$hash")
  printf '== upload %s\n' "$id"
  ssh "$host" "mkdir -p -m 700 $base $base/releases $base/logs $base/backups $base/shared"
  rsync -az --chmod=Du=rwx,Dgo=,Fu=rw,Fgo= "$stage/src/" "$host:$base/releases/$id/"
fi
log=$base/logs/$command-$id.log
ssh "$host" "chmod 700 $base/releases/$id/docker/*.sh && systemd-run --quiet --unit=ogt-$command-$id --property=StandardOutput=truncate:$log --property=StandardError=inherit /bin/bash -c 'bash $base/releases/$id/docker/vps.sh $command $id; echo OGT_EXIT=\$?'"

# Follow the remote log until the unit reports its exit code.
local_log=.local/$command-$id.log
: > "$local_log"
offset=0
while :; do
  if ssh -o ConnectTimeout=15 "$host" "tail -c +$((offset + 1)) $log 2>/dev/null" > "$stage/chunk"; then
    cat "$stage/chunk"
    cat "$stage/chunk" >> "$local_log"
    offset=$((offset + $(wc -c < "$stage/chunk")))
    status=$(sed -n 's/^OGT_EXIT=//p' "$local_log")
    [ -n "$status" ] && break
    # A unit that is gone without OGT_EXIT was killed (e.g. the VPS was reset).
    if ! ssh "$host" "systemctl is-active --quiet ogt-$command-$id"; then
      sleep 2
      ssh "$host" "tail -c +$((offset + 1)) $log 2>/dev/null" | tee -a "$local_log"
      status=$(sed -n 's/^OGT_EXIT=//p' "$local_log")
      [ -n "$status" ] && break
      printf 'The release unit on the VPS stopped without a result (was the VPS restarted?). Log: %s\n' "$local_log" >&2
      exit 1
    fi
  fi
  sleep 10
done
[ "$status" = 0 ] || { printf 'Release %s failed (log: %s)\n' "$id" "$local_log" >&2; exit 1; }
printf 'Release %s: %s finished.\n' "$id" "$command"
