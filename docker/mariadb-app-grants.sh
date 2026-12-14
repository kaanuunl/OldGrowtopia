#!/bin/sh
# Least privilege for the application account (MARIADB_USER): data access plus the
# CREATE/ALTER/INDEX the game server's startup migrations need, but no DROP,
# TRIGGER, EVENT or stored routines. A hijacked connection can then neither drop
# tables nor plant code that keeps running inside the database.
#
# Piped into the MariaDB container before the applications connect (grants bind at
# connection time): `ogt switch`/`ogt db-grants` on the VPS, `mac-local.sh up` on the Mac.
# MARIADB_APP_EXTRA_PRIVILEGES adds test-only rights (", TRIGGER" for fault injection).
set -e
# The image grants on the name with `_` escaped (a literal underscore, not a wildcard).
db=$(printf '%s' "$MARIADB_DATABASE" | sed 's/_/\\_/g')
MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot --protocol=socket <<SQL
REVOKE ALL PRIVILEGES ON \`$db\`.* FROM '$MARIADB_USER'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX${MARIADB_APP_EXTRA_PRIVILEGES:-} ON \`$db\`.* TO '$MARIADB_USER'@'%';
SQL
MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -uroot --protocol=socket -N -e "SHOW GRANTS FOR '$MARIADB_USER'@'%'" | grep -v 'IDENTIFIED BY'
