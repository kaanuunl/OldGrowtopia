#!/bin/sh
# Runs the whole test suite; prints each test's result on one line.
# Exits with 1 when any of them fails.
cd /app

TESTS="${TESTS:-roles hierarchy crypto password-rehash cache-security db-crypto pricing features login-otp remember registration security site-security session-pages token ltoken gt-blob token-authority heartbeat datetime i18n messages mobile payout exchange economy ping smoke game world rttex receipt ledger market games locks notify server game-db isolated-test-guard client-configs discord discord-bot}"

failed=""
for t in $TESTS; do
  out=$(npm run -s "test:$t" 2>&1)
  rc=$?
  if [ $rc -eq 0 ]; then
    echo "PASS  $t  :: $(echo "$out" | tail -1)"
  else
    echo "FAIL  $t"
    # Every failed check, then the end of the output (stack traces left out)
    echo "$out" | grep -E '\[FAIL\]' | head -40 | sed 's/^/        /'
    echo "$out" | grep -vE '^\s+at |\[PASS\]|\[FAIL\]' | tail -25 | sed 's/^/        /'
    failed="$failed $t"
  fi
done

if [ -n "$failed" ]; then
  echo "\nFAILED:$failed"
  exit 1
fi
echo "\nAll passed."
