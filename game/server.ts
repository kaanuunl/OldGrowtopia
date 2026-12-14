import "./env";
import { Base } from "./core/Base";
import { checkPortInUse } from "./utils/index";
import config from "./config";
import logger from "./logger";

/**
 * OldGrowtopia game server.
 *
 * pm2 runs this file with `tsx game/server.ts`
 * (see `ecosystem.config.cjs`).
 *
 * The architecture is taken from JadlionHD/GrowServer: the packet layer,
 * the world/tile model and the action and tank routers come from there.
 * The database, authentication and asset CDN were adapted to this project -
 * player, world and balance records live in a single SQLite file SHARED
 * WITH THE SITE.
 */

/*
 * Port check BEFORE the `new Base()` CALL.
 *
 * The ENet socket is bound in Base's constructor (`new Client({ enet: ... })`),
 * before `start()` runs. The check used to live in start() and was never
 * reached: with the port in use the server died with the native layer's raw
 * panic -
 *
 *     thread '<unnamed>' panicked at src\host.rs:56:66:
 *     called `Result::unwrap()` on an `Err` value:
 *     Os { code: 10048, kind: AddrInUse, ... }
 *
 * This happens in every setup where two game servers are on the same
 * machine: the C++ game server and this one want the same UDP port. Now we
 * look first, then bind.
 *
 * Top-level `await` is NOT used: the package is not `"type": "module"`,
 * tsx compiles this file to CJS and esbuild says "Top-level await is
 * currently not supported with the cjs output format" and the server never
 * starts.
 */
async function main(): Promise<void> {
  const port = config.web.port;
  if (await checkPortInUse(port)) {
    logger.error(
      `UDP ${port} is in use - another game server may be running ` +
        "(C++ server: `npm run server`). Stop it first.",
    );
    process.exit(1);
  }

  const server = new Base();

  void server.start();

  for (const signal of ["SIGINT", "SIGQUIT", "SIGTERM"] as const) {
    process.on(signal, () => void server.shutdown());
  }
}

void main();

process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled promise rejection:", reason);
});

/**
 * An uncaught error does not kill the process.
 *
 * If a packet is sent to a dropped connection, the ENet layer throws a
 * synchronous error ("Cannot send to an ENet peer because it is not
 * connected"). In the previous version this error took down the whole
 * server: one player disconnecting kicked everyone out. The error is
 * written to the log and the server stays up.
 */
process.on("uncaughtException", (err) => {
  logger.error("Uncaught error:", err);
});
