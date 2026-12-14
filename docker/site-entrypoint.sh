#!/bin/sh
# Site container start: schema + seed + (when requested) test account, then the command.
set -e

npx prisma db push --skip-generate >/dev/null
npx tsx prisma/seed.ts

# Tests use the oldest account and TEST_PASSWORD. DEV_GROWID/DEV_PASSWORD are
# set only in the test environment; production skips this step.
if [ -n "$DEV_GROWID" ] && [ -n "$DEV_PASSWORD" ]; then
  npx tsx scripts/set-developer.ts
fi

exec "$@"
