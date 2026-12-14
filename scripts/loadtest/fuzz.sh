#!/bin/sh
# One fuzzing round against the ISOLATED Mac stack's sanitizer server (scripts/loadtest/compose.fuzz.yml):
#   sh scripts/loadtest/fuzz.sh <prefix> <bots> <seconds> <seed> <role>
# Prints the fuzzer's summary and the sanitizer reports / handler errors logged during this round only.
set -u
prefix=$1; bots=$2; seconds=$3; seed=$4; role=$5
log_lines() { docker exec oldgrowtopia-mac-server-1 sh -c 'wc -l < /logs/game-server-out.log' 2>/dev/null || echo 0; }
python3 scripts/loadtest/fuzz-grants.py "$prefix" "$bots" 40 | docker exec -i oldgrowtopia-mac-mariadb-1 sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" oldgrowtopia_test'
from=$(log_lines)
started=$(docker inspect --format '{{.State.StartedAt}}' oldgrowtopia-mac-server-1)
docker run --rm --platform linux/amd64 --memory 512m --network oldgrowtopia-mac_local --env-file .local/mac.env --entrypoint ./fuzzbot ogt-loadbot server 17091 "$bots" "$seconds" "$seed" "$role" "$prefix" 2>&1 | tail -2
echo "server: was=$started now=$(docker inspect --format '{{.State.StartedAt}} {{.State.Status}} restarts={{.RestartCount}}' oldgrowtopia-mac-server-1)"
docker stats --no-stream --format 'server mem {{.MemUsage}}' oldgrowtopia-mac-server-1
docker exec oldgrowtopia-mac-server-1 sh -c "tail -n +$((from + 1)) /logs/game-server-out.log | grep -n -E 'AddressSanitizer|runtime error|terminate called|what\(\)|SUMMARY:|\[error\]|HANDLER_EXCEPTION|^    #[0-9]+ .*(include|/src)/' | grep -v 'bits/' | head -40" 2>&1 | cut -c1-240
