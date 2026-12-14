#!/bin/sh
# Materialize exactly what Docker sees before running either application build.
#
#   sh docker/audit-mac-context.sh        audit only
#   sh docker/audit-mac-context.sh DIR    also keep the audited files in the empty DIR (deploy)
#
# The fingerprint of the audited source goes to .local/context.sha256.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
mkdir -p .local
if [ -n "${1:-}" ]; then
  context=$1
  mkdir -p "$context"
  if [ -n "$(ls -A "$context")" ]; then
    printf '%s must be empty\n' "$context" >&2
    exit 1
  fi
else
  context=$(mktemp -d "$PWD/.local/context-audit.XXXXXX")
  trap 'rm -rf "$context"' EXIT HUP INT TERM
fi
printf 'FROM scratch\nCOPY . /\n' | docker build --file - --output "type=local,dest=$context" . > .local/context-audit.log 2>&1
for blocked in .env .env.local .local node_modules .next .next-build .cache .tools certs logs data/mariadb data/backups data/geo data/founder-credentials.json docker/test.env docker/secrets.env server/build server/mysql_login.txt; do
  if [ -e "$context/$blocked" ]; then
    printf 'Unsafe Docker context: %s\n' "$blocked" >&2
    exit 1
  fi
done
unsafe=$(find "$context" -type f \( -name '*.env' -o -name '.env*' -o -name '*.secret' -o -name '*.db' -o -name '*.db-*' -o -name '*.sqlite*' -o -name '*.sql' -o -name '*.pem' -o -name '*.key' -o -name '*.crt' -o -name '*.p12' -o -name '*.pfx' -o -name '*.exe' -o -name '*.dll' -o -name '*.lib' -o -name '*.out' -o -name '*.o' -o -name '*.gch' -o -name '*.tsbuildinfo' \) -print)
if [ -n "$unsafe" ]; then
  printf 'Unsafe Docker context paths:\n%s\n' "$unsafe" >&2
  exit 1
fi
if grep -rlE -- '-----BEGIN ([A-Z]+ )?PRIVATE KEY-----' "$context" >&2; then
  printf 'Private key material in Docker context (files above).\n' >&2
  exit 1
fi
if [ -n "$(find "$context/data" -type f ! -path "$context/data/items.dat" -print)" ]; then
  printf 'Unexpected data file in Docker context.\n' >&2
  exit 1
fi
# Broad exclusions must not drop application source (e.g. **/logs once hid admin routes).
missing=$(find src game proxy discord-bot server/include server/main.cpp -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.js' -o -name '*.mjs' -o -name '*.cjs' -o -name '*.css' -o -name '*.cpp' -o -name '*.hpp' -o -name '*.h' \) ! -path '*/node_modules/*' -print | while IFS= read -r f; do [ -e "$context/$f" ] || printf '%s\n' "$f"; done)
if [ -n "$missing" ]; then
  printf 'Source files missing from Docker context:\n%s\n' "$missing" >&2
  exit 1
fi
(cd "$context" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256) | shasum -a 256 | cut -d' ' -f1 > .local/context.sha256
printf 'Docker context audit passed: source only; no copied databases, secrets or build outputs (%s).\n' "$(cut -c1-12 .local/context.sha256)"
