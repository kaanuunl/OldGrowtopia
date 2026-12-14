#!/bin/sh
# Always use explicit local settings, never the copied root .env or docker/test.env.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
settings="$PWD/.local/mac.env"
umask 077
mkdir -p .local
if [ ! -f "$settings" ]; then
  password=$(openssl rand -hex 24)
  db_password=$(openssl rand -hex 24)
  cat > "$settings" <<ENV
MAC_LOCAL_ENV_VERSION=1
MAC_DB_ROOT_PASSWORD=$(openssl rand -hex 32)
MAC_DB_PASSWORD=$db_password
DATABASE_URL=file:/data/site.db
AUTH_SECRET=$(openssl rand -hex 32)
ENCRYPTION_KEY=$(openssl rand -hex 32)
SECURE_COOKIES=false
SITE_URL=http://localhost:3111
PUBLIC_SITE_URL=http://localhost:3111
ALLOWED_ORIGINS=localhost:3111,127.0.0.1:3111,site:3000
GAME_PUBLIC_HOST=127.0.0.1
GAME_PORT=17091
LOGIN_HOST=localhost:3111
GAME_CDN_HOST=localhost:3111
GAME_CDN_PATH=cache/
GAME_MAINTENANCE=
GAME_SERVER=cpp
GAME_DB_HOST=mariadb
GAME_DB_PORT=3306
GAME_DB_USER=mac_test
GAME_DB_PASSWORD=$db_password
GAME_DB_NAME=oldgrowtopia_test
GAME_MAX_CONNECTIONS_PER_IP=64
GAME_LOG_LEVEL=info
DEV_GROWID=MacTester
DEV_PASSWORD=$password
TEST_GROWID=MacTester
TEST_PASSWORD=$password
SMOKE_BASE=http://site:3000
SERVER_HOST=server
SERVER_PORT=17091
MAIL_DEV_LOG=true
SMTP_HOST=
ANTHROPIC_API_KEY=
NEXT_TELEMETRY_DISABLED=1
ENV
  printf 'Created fresh local keys in .local/mac.env (mode 600).\n'
fi
chmod 600 "$settings"
# Keys added after the file was first made: appended once, fresh per stack (the bot API's shared secret)
grep -q '^BOT_API_SECRET=' "$settings" || printf 'BOT_API_SECRET=%s\n' "$(openssl rand -hex 32)" >> "$settings"
# Limit Compose interpolation to this file rather than inherited VPS variables.
unset COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES MAC_DB_PASSWORD MAC_DB_ROOT_PASSWORD
compose() {
  docker compose --env-file "$settings" -p oldgrowtopia-mac -f docker/compose.mac.yml "$@"
}
# .local/built.sha256 = source in the running images; .local/tested.sha256 = source that passed
# the whole suite. docker/deploy-vps.sh publishes only the tested source.
case "${1:-up}" in
  up) compose config --quiet; sh docker/audit-mac-context.sh; compose build
      # Production's database rights before anything connects (grants bind at connection time).
      compose up -d --wait mariadb
      compose exec -T mariadb sh -s < docker/mariadb-app-grants.sh
      compose up -d --wait mariadb server site dev-game gateway
      cp .local/context.sha256 .local/built.sha256 ;;
  audit) sh docker/audit-mac-context.sh ;;
  test)
    if [ -n "${TESTS:-}" ]; then
      compose --profile test run --rm -e TESTS="$TESTS" tests  # partial run: never marks the source as tested
    else
      compose --profile test run --rm tests
      cp .local/built.sha256 .local/tested.sha256
      printf 'Tested source recorded: %s\n' "$(cut -c1-12 .local/tested.sha256)"
    fi ;;
  status) compose ps ;;
  logs) compose logs --tail 100; compose exec -T server tail -n 100 /logs/game-server-out.log ;;
  stop) compose stop ;;
  down) compose down ;;
  clean) compose down -v ;;  # also deletes this stack's test database volumes
  *) printf 'Usage: %s [up|audit|test|status|logs|stop|down|clean]\n' "$0" >&2; exit 2 ;;
esac
