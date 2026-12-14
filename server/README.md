# OldGrowtopia game server (C++)

The game server that runs in production. Accounts live on the site; the player logs in
with the site's signed token (`include/tools/site_token.cpp`), the game data is written to
the `oldgrowtopia` database in MariaDB and the site reads it from there.

## Windows (production VDS)

1. Install [MSYS2](https://www.msys2.org/) and [MariaDB Server](https://mariadb.org/download/).
2. In the MSYS2 `ucrt64` shell:

   ```bash
   pacman -S --needed mingw-w64-ucrt-x86_64-{gcc,openssl} make
   cd server
   PATH=/c/msys64/ucrt64/bin:/c/msys64/usr/bin:$PATH make OS=Windows_NT -j4
   ```

   `OS=Windows_NT` is REQUIRED: if it is not given, the Makefile picks the Linux branch.
3. From the project root run `npx pm2 start ecosystem.config.cjs` - the server starts
   under the name `game-server`, with AUTH_SECRET and the MSYS2 DLL path. To try it by
   hand use `npm run server`.

## Linux / Docker

```bash
apt-get install build-essential libssl-dev libmariadb-dev
make -j"$(nproc)"
./main.out
```

The Docker test environment builds this folder with `docker/server.Dockerfile`.

## Settings

| File | Contents |
| --- | --- |
| `mysql_login.txt` | `host|...`, `user|...`, `password|...` - MariaDB connection |
| `server_data.php` | address reported to the client, port, `loginurl` (site address) |
| `AUTH_SECRET` (environment) | must be the SAME as the site's `.env` value |

`GAME_DB_HOST`, `GAME_DB_PORT`, `GAME_DB_USER`, `GAME_DB_PASSWORD` and
`GAME_DB_NAME` in the process environment override `mysql_login.txt`. Defaults
are `127.0.0.1:3306`, user `root`, an empty password and database `oldgrowtopia`.
The port must be 1–65535 and the database name must contain 1–64 ASCII letters,
digits or underscores. Environment credentials are never written to the file.
The native configuration can be checked without connecting to MariaDB with
`node scripts/test-server-db-config.mjs` from the project root.

The schema is created from inside the code at startup (`include/database/database.cpp`).
If a database left over from older versions exists, its tables are moved to the
`oldgrowtopia` database on the first start; no data is lost. This legacy migration
only runs for the default database; an alternate name such as `oldgrowtopia_test`
does not move or drop legacy production tables.

## License

Apache License 2.0 (`LICENSE`). The upstream project's copyright notice is kept at the
top of `main.cpp`, as the license requires.
