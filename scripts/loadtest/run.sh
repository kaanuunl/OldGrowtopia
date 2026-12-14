#!/bin/sh
# Load test series against the ISOLATED Mac stack: for each bot count, run the bot,
# sample the game server's CPU/memory every 2 s and count its [slow] log lines.
#   sh scripts/loadtest/run.sh <out-dir> <counts...>
set -u
out=$1; shift
mkdir -p "$out"
for n in "$@"; do
  before=$(docker exec oldgrowtopia-mac-server-1 sh -c 'grep -c "\[slow\]" /logs/game-server-out.log' 2>/dev/null || echo 0)
  ( while :; do docker stats --no-stream --format '{{.CPUPerc}} {{.MemUsage}}' oldgrowtopia-mac-server-1; sleep 2; done ) > "$out/stats-$n.txt" 2>/dev/null &
  sampler=$!
  hold=60; ramp=25
  prefix="lt$n"; heavy_env=""
  if [ -n "${LOADBOT_HEAVY:-}" ]; then
    # Heavy players: 1,000,000 gems (for /sb) and 200 Dirt (to put back what they break), delivered on entry
    prefix="hv$n"; heavy_env="-e LOADBOT_HEAVY=1"
    docker exec oldgrowtopia-mac-mariadb-1 sh -c "mariadb -uroot -p\"\$MARIADB_ROOT_PASSWORD\" oldgrowtopia_test -e \"INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) SELECT CONCAT('$prefix', seq), 1000000, 2, 200, 'load test', UNIX_TIMESTAMP(), CONCAT('load:$prefix', seq) FROM seq_0_to_$((n - 1))\""
  fi
  timeout $((n / ramp + 300)) docker run --rm --platform linux/amd64 --network oldgrowtopia-mac_local --env-file .local/mac.env $heavy_env ogt-loadbot server 17091 "$n" "$hold" $((n / 25 + 1)) "$prefix" "$ramp" > "$out/bots-$n.log" 2>&1
  kill "$sampler" 2>/dev/null
  after=$(docker exec oldgrowtopia-mac-server-1 sh -c 'grep -c "\[slow\]" /logs/game-server-out.log' 2>/dev/null || echo 0)
  peak=$(awk '{gsub("%","",$1); if ($1+0>m) m=$1+0} END{print m}' "$out/stats-$n.txt")
  mem=$(tail -1 "$out/stats-$n.txt" | awk '{print $2}')
  echo "N=$n cpu_peak=${peak}% mem_end=$mem slow_lines=$((after - before)) $(grep SUMMARY "$out/bots-$n.log")"
  sleep 20
done
