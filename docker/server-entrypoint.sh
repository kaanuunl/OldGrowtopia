#!/bin/sh
# Writes the C++ server's settings from environment variables to files, then starts it.
#
# The server reads the MariaDB login from mysql_login.txt and the address it
# tells clients from server_data.php; both must be in the working directory.
set -e

printf 'host|%s\nuser|%s\npassword|%s' \
  "${GAME_DB_HOST:-mariadb}" "${GAME_DB_USER:-root}" "${GAME_DB_PASSWORD:-}" > mysql_login.txt

if [ -n "$GAME_PUBLIC_HOST" ]; then
  sed -i "s/^server|.*/server|${GAME_PUBLIC_HOST}/" server_data.php
fi
if [ -n "$LOGIN_HOST" ]; then
  sed -i "s/^loginurl|.*/loginurl|${LOGIN_HOST}/" server_data.php
fi

exec ./main.out
