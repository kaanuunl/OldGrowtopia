/**
 * Logger of the game server.
 *
 * GrowServer uses pino + pino-pretty. Here pm2 already adds a timestamp to
 * every line and the logs land in `~/.pm2/logs/dev-game-out.log`; a second
 * formatter layer would be an unnecessary dependency.
 *
 * The level is set with `GAME_LOG_LEVEL` (debug | info | warn | error).
 * The default is `info`: packet-by-packet debug logging is only enabled on
 * request, otherwise it writes hundreds of lines per second.
 */

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, fatal: 50 } as const;

type Level = keyof typeof LEVELS;

function currentLevel(): number {
  const raw = String(process.env.GAME_LOG_LEVEL ?? "").toLowerCase() as Level;
  if (raw in LEVELS) return LEVELS[raw];
  // Old flag: GAME_DEBUG=1 enables verbose logging
  if (process.env.GAME_DEBUG === "1") return LEVELS.debug;
  return LEVELS.info;
}

const threshold = currentLevel();

/** Flattens objects, errors and strings into a single line. */
function format(args: unknown[]): string {
  return args
    .map((a) => {
      if (a instanceof Error) return `${a.message}\n${a.stack ?? ""}`;
      if (typeof a === "object" && a !== null) {
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      }
      return String(a);
    })
    .join(" ");
}

function emit(level: Level, args: unknown[]) {
  if (LEVELS[level] < threshold) return;
  const line = `[game] ${format(args)}`;
  if (level === "error" || level === "fatal") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (...args: unknown[]) => emit("debug", args),
  info: (...args: unknown[]) => emit("info", args),
  warn: (...args: unknown[]) => emit("warn", args),
  error: (...args: unknown[]) => emit("error", args),
  fatal: (...args: unknown[]) => emit("fatal", args),
  child: () => logger,
};

export const createLogger = () => logger;
export const debug = logger.debug;
export const info = logger.info;
export const warn = logger.warn;
export const error = logger.error;
export const fatal = logger.fatal;

export default logger;
