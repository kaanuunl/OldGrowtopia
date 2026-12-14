#!/bin/sh
# Heavy load with the bots split over several processes (one bot process saturates
# around 30k packets a second): sh scripts/loadtest/run-split.sh <out-dir> <total> <per-process>
set -u
out=$1; total=$2; per=$3
mkdir -p "$out"; rm -f "$out"/split-*.log
procs=$((total / per))
for k in $(seq 1 "$procs"); do
  prefix="h${total}p${k}x"
  docker exec oldgrowtopia-mac-mariadb-1 sh -c "mariadb -uroot -p\"\$MARIADB_ROOT_PASSWORD\" oldgrowtopia_test -e \"INSERT INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) SELECT CONCAT('$prefix', seq), 1000000, 2, 200, 'load test', UNIX_TIMESTAMP(), CONCAT('load:$prefix', seq) FROM seq_0_to_$((per - 1))\""
done
before=$(docker exec oldgrowtopia-mac-server-1 sh -c 'grep -c "\[slow\]" /logs/game-server-out.log' 2>/dev/null || echo 0)
( while :; do docker stats --no-stream --format '{{.CPUPerc}} {{.MemUsage}}' oldgrowtopia-mac-server-1; sleep 2; done ) > "$out/stats.txt" 2>/dev/null &
sampler=$!
for k in $(seq 1 "$procs"); do
  # Worlds of 25 players: each process gets its own worlds
  timeout 600 docker run --rm --platform linux/amd64 --network oldgrowtopia-mac_local --env-file .local/mac.env -e LOADBOT_HEAVY=1 ogt-loadbot server 17091 "$per" 60 $((per / 25)) "h${total}p${k}x" 10 > "$out/split-$k.log" 2>&1 &
done
wait_for=0
while [ "$(grep -l SUMMARY "$out"/split-*.log 2>/dev/null | wc -l)" -lt "$procs" ] && [ $wait_for -lt 700 ]; do sleep 5; wait_for=$((wait_for + 5)); done
kill "$sampler" 2>/dev/null
after=$(docker exec oldgrowtopia-mac-server-1 sh -c 'grep -c "\[slow\]" /logs/game-server-out.log' 2>/dev/null || echo 0)
peak=$(awk '{gsub("%","",$1); if ($1+0>m) m=$1+0} END{print m}' "$out/stats.txt")
echo "TOTAL=$total cpu_peak=${peak}% slow_lines=$((after - before))"
grep -h SUMMARY "$out"/split-*.log | sed 's/SUMMARY //' | python3 -c "
import sys, json
rows=[json.loads(l) for l in sys.stdin if l.strip()]
s=lambda k: sum(r[k] for r in rows)
mx=lambda k: max(r[k] for r in rows)
print(json.dumps({'bots':s('bots'),'in_world':s('in_world'),'dropped':s('dropped'),'login_failures':s('login_failures'),'cmd_p50_max':mx('cmd_p50'),'cmd_p95_max':mx('cmd_p95'),'cmd_p99_max':mx('cmd_p99'),'rtt_p95_max':mx('rtt_p95'),'join_p95_max':mx('join_p95')}))"
